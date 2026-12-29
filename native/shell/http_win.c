// The document engine asks Windows for one public HTML response at a time. No web profile,
// ambient credentials, script requests or subresources. Blood owns the bytes after receive().
#include <windows.h>
#include <winhttp.h>
#include <shlwapi.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define ADDRESS 4096
#define BODY 1500000
#define DEADLINE 20000

enum { INVALID_URL = -1, UNREACHABLE = -2, NOT_HTML = -3, TOO_BIG = -4, REDIRECTS = -5 };

// Only an isolated offscreen window may exercise the local HTTP fixture.
bool rout_http_fixture(void);

typedef struct {
    LONG serial;
    bool fixture;
    wchar_t url[ADDRESS + 1];
    uint8_t *bytes;
    int length;
    ULONGLONG deadline;
} Load;

static SRWLOCK lock = SRWLOCK_INIT;
static volatile LONG serial;
static unsigned workers;
static Load *ready;

static bool decode(const uint8_t *src, size_t len, wchar_t *dest) {
    if (!len || len > ADDRESS || memchr(src, 0, len)) return false;
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)src, (int)len, dest, ADDRESS);
    dest[n] = 0;
    return n > 0;
}

static bool allowed(const wchar_t *url, bool fixture) {
    bool secure = !_wcsnicmp(url, L"https://", 8);
    if (!secure && !(fixture && !_wcsnicmp(url, L"http://127.0.0.1:", 17))) return false;
    const wchar_t *host = url + (secure ? 8 : 7);
    size_t n = wcscspn(host, L"/?#");
    if (!n || n > 300) return false;
    for (size_t i = 0; i < n; ++i) {
        if (host[i] > 126 || host[i] == L'@' || host[i] == L'%') return false;
    }
    for (const wchar_t *p = url; *p; ++p) {
        if (*p <= 32 || *p == 127 || *p == L'\\' || (*p >= 0x202a && *p <= 0x202e) || (*p >= 0x2066 && *p <= 0x2069)) return false;
    }
    URL_COMPONENTS u = { .dwStructSize = sizeof(u), .dwHostNameLength = (DWORD)-1 };
    return WinHttpCrackUrl(url, 0, ICU_REJECT_USERPWD, &u) && u.dwHostNameLength && u.nPort &&
        (secure ? u.nScheme == INTERNET_SCHEME_HTTPS : u.nScheme == INTERNET_SCHEME_HTTP);
}

static bool combine(const wchar_t *base, const wchar_t *href, wchar_t *out, bool fixture) {
    DWORD room = ADDRESS + 1;
    return SUCCEEDED(UrlCombineW(base, href, out, &room, URL_ESCAPE_SPACES_ONLY)) && allowed(out, fixture);
}

uint64_t rout_host_resolve(const uint8_t *base, size_t nb, const uint8_t *href, size_t nh, uint8_t *out, size_t size) {
    wchar_t b[ADDRESS + 1], h[ADDRESS + 1], url[ADDRESS + 1];
    bool fixture = rout_http_fixture();
    if (!decode(base, nb, b) || !allowed(b, fixture) || !decode(href, nh, h) || !combine(b, h, url, fixture)) return 0;
    return WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, url, (int)wcslen(url), (char *)out, (int)size, NULL, NULL);
}

static bool active(const Load *job) {
    return job->serial == InterlockedCompareExchange(&serial, 0, 0) && GetTickCount64() < job->deadline;
}

// A short history of already visited documents, not an HTTP cache. Don't retain responses
// that require revalidation, or where the server declined storage.
static bool remember(HINTERNET req) {
    DWORD index = 0;
    for (;;) {
        wchar_t value[1024];
        DWORD size = sizeof(value);
        if (!WinHttpQueryHeaders(req, WINHTTP_QUERY_CACHE_CONTROL, NULL, value, &size, &index)) {
            return GetLastError() == ERROR_WINHTTP_HEADER_NOT_FOUND;
        }
        if (StrStrIW(value, L"no-store") || StrStrIW(value, L"no-cache") || StrStrIW(value, L"private") ||
            StrStrIW(value, L"must-revalidate") || StrStrIW(value, L"max-age=0")) return false;
    }
}

static int body(Load *job, HINTERNET req) {
    wchar_t type[512];
    DWORD n = sizeof(type);
    if (!WinHttpQueryHeaders(req, WINHTTP_QUERY_CONTENT_TYPE, NULL, type, &n, NULL)) return NOT_HTML;
    type[wcscspn(type, L"; \t")] = 0;
    if (_wcsicmp(type, L"text/html") && _wcsicmp(type, L"application/xhtml+xml")) return NOT_HTML;
    job->bytes = malloc(1 + ADDRESS + 1 + BODY + 1);
    if (!job->bytes) return UNREACHABLE;
    int head = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, job->url, (int)wcslen(job->url),
                                   (char *)job->bytes + 1, ADDRESS, NULL, NULL);
    if (!head) return INVALID_URL;
    job->bytes[0] = remember(req) ? '1' : '0';
    job->bytes[++head] = '\n';
    ++head;
    DWORD used = 0;
    while (active(job)) {
        DWORD left = BODY + 1 - used, got = 0;
        if (!WinHttpReadData(req, job->bytes + head + used, left < 32768 ? left : 32768, &got)) return UNREACHABLE;
        if (!got) return head + (int)used;
        used += got;
        if (used > BODY) return TOO_BIG;
    }
    return UNREACHABLE;
}

// A zero return is a validated redirect. Never let WinHTTP follow one on our behalf.
static int response(Load *job, HINTERNET req) {
    DWORD off = WINHTTP_DISABLE_AUTHENTICATION | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS;
    DWORD unzip = WINHTTP_DECOMPRESSION_FLAG_GZIP | WINHTTP_DECOMPRESSION_FLAG_DEFLATE;
    if (!WinHttpSetOption(req, WINHTTP_OPTION_DISABLE_FEATURE, &off, sizeof(off)) ||
        !WinHttpSetOption(req, WINHTTP_OPTION_DECOMPRESSION, &unzip, sizeof(unzip)) ||
        !WinHttpSendRequest(req, L"Accept: text/html,application/xhtml+xml\r\n", (DWORD)-1, NULL, 0, 0, 0) ||
        !WinHttpReceiveResponse(req, NULL)) return UNREACHABLE;
    DWORD status = 0, n = sizeof(status);
    if (!WinHttpQueryHeaders(req, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, NULL, &status, &n, NULL)) return UNREACHABLE;
    if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
        wchar_t location[ADDRESS + 1], url[ADDRESS + 1];
        n = sizeof(location);
        if (!WinHttpQueryHeaders(req, WINHTTP_QUERY_LOCATION, NULL, location, &n, NULL) ||
            !combine(job->url, location, url, job->fixture && !_wcsnicmp(job->url, L"http://", 7))) return INVALID_URL;
        wcscpy(job->url, url);
        return 0;
    }
    if (status != 200) return status >= 100 && status <= 599 ? -(int)status : UNREACHABLE;
    return body(job, req);
}

static int request(Load *job, HINTERNET session) {
    wchar_t host[306], path[ADDRESS + 2];
    URL_COMPONENTS u = { .dwStructSize = sizeof(u), .lpszHostName = host, .dwHostNameLength = ARRAYSIZE(host) };
    if (!WinHttpCrackUrl(job->url, 0, ICU_REJECT_USERPWD, &u)) return INVALID_URL;
    bool secure = u.nScheme == INTERNET_SCHEME_HTTPS;
    const wchar_t *authority = job->url + (secure ? 8 : 7);
    const wchar_t *suffix = authority + wcscspn(authority, L"/?#");
    size_t length = wcscspn(suffix, L"#");
    int start = *suffix == L'/' ? 0 : 1;
    path[0] = L'/';
    wmemcpy(path + start, suffix, length);
    path[start + length] = 0;
    HINTERNET connection = WinHttpConnect(session, host, u.nPort, 0);
    if (!connection) return UNREACHABLE;
    HINTERNET req = WinHttpOpenRequest(connection, L"GET", path, NULL, NULL, NULL, secure ? WINHTTP_FLAG_SECURE : 0);
    int result = req ? response(job, req) : UNREACHABLE;
    if (req) WinHttpCloseHandle(req);
    WinHttpCloseHandle(connection);
    return result;
}

static void release(Load *job) {
    if (job) {
        free(job->bytes);
        free(job);
    }
}

static DWORD WINAPI load(void *work) {
    Load *job = work;
    job->length = UNREACHABLE;
    HINTERNET session = WinHttpOpen(L"Rout/0.1 (native document)", WINHTTP_ACCESS_TYPE_NO_PROXY, NULL, NULL, 0);
    if (session) {
        WinHttpSetTimeouts(session, 5000, 6000, 6000, 8000);
        for (int hop = 0; hop <= 5 && active(job); ++hop) {
            job->length = request(job, session);
            if (job->length) break;
            job->length = REDIRECTS;
        }
        WinHttpCloseHandle(session);
    }
    AcquireSRWLockExclusive(&lock);
    --workers;
    if (serial == job->serial) ready = job;
    else release(job);
    ReleaseSRWLockExclusive(&lock);
    return 0;
}

// Only the visible document owns the mailbox. A superseded request cannot publish into the next tab.
int64_t rout_host_fetch(const uint8_t *url, size_t len) {
    AcquireSRWLockExclusive(&lock);
    LONG ticket = InterlockedIncrement(&serial);
    release(ready);
    ready = NULL;
    int code = 0;
    if (len) {
        Load *job = workers < 4 ? calloc(1, sizeof(*job)) : NULL;
        if (!job) code = UNREACHABLE;
        else {
            job->serial = ticket;
            job->fixture = rout_http_fixture();
            job->deadline = GetTickCount64() + DEADLINE;
            if (!decode(url, len, job->url) || !allowed(job->url, job->fixture)) code = INVALID_URL;
            else if (!QueueUserWorkItem(load, job, WT_EXECUTELONGFUNCTION)) code = UNREACHABLE;
            else ++workers;
            if (code) release(job);
        }
    }
    ReleaseSRWLockExclusive(&lock);
    return code;
}

// Size query with an empty slice, then take the result (history flag, final URL, newline, decompressed HTML).
int64_t rout_host_receive(uint8_t *out, size_t len) {
    AcquireSRWLockExclusive(&lock);
    int count = ready ? ready->length : 0;
    if (count < 0 || (count && len >= (size_t)count)) {
        if (count > 0) memcpy(out, ready->bytes, count);
        release(ready);
        ready = NULL;
    }
    ReleaseSRWLockExclusive(&lock);
    return count;
}
