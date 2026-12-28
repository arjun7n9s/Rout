// Programs Rout starts and talks to over their input and output. Blood can start one and wait for it, but on Windows it
// can't hold a conversation with one yet.
//
// Three threads to a child: one for each of its outputs, one for its input, since every one of them can block. They meet
// the interface's thread at a lock, and wake it when there's something to look at. A child and everything it starts are
// in a job that ends with Rout, however Rout ends.
#include <windows.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

// The UI library's: makes its loop go round once more. Fine to call from any thread.
void blood_win_wake_ui(void);

#define MAX_CHILDREN 32

typedef struct {
    uint8_t *data;
    size_t used, cap;
} Bytes;

typedef struct {
    SRWLOCK lock;
    LONG owners; // the threads, and the table while it's in there
    int32_t id;
    HANDLE process, job, wake;
    HANDLE to, from[2];
    Bytes input, output[2];
    int reading; // how many of the outputs are still open
    bool exited, closing;
    DWORD code;
} Child;

typedef struct {
    Child *child;
    int which;
} Reader;

static Child *children[MAX_CHILDREN];
static int32_t last_id;

static bool add(Bytes *to, const uint8_t *data, size_t len) {
    if (to->used + len > to->cap) {
        size_t cap = to->cap ? to->cap : 4096;
        while (cap < to->used + len) cap *= 2;
        uint8_t *more = realloc(to->data, cap);
        if (!more) return false;
        to->data = more;
        to->cap = cap;
    }
    if (len) memcpy(to->data + to->used, data, len);
    to->used += len;
    return true;
}

static void let_go(Child *child) {
    if (InterlockedDecrement(&child->owners)) return;
    if (child->to) CloseHandle(child->to);
    for (int i = 0; i < 2; i++) {
        if (child->from[i]) CloseHandle(child->from[i]);
        free(child->output[i].data);
    }
    free(child->input.data);
    CloseHandle(child->process);
    CloseHandle(child->job);
    CloseHandle(child->wake);
    free(child);
}

static DWORD WINAPI read_output(void *arg) {
    Reader reader = *(Reader *)arg;
    free(arg);
    Child *child = reader.child;
    uint8_t *chunk = malloc(65536);
    DWORD got = 0;
    while (chunk && ReadFile(child->from[reader.which], chunk, 65536, &got, NULL) && got) {
        AcquireSRWLockExclusive(&child->lock);
        // What it complains about is only shown when it fails: the end of it is enough.
        if (reader.which == 1 && child->output[1].used > 65536) {
            memmove(child->output[1].data, child->output[1].data + 32768, child->output[1].used - 32768);
            child->output[1].used -= 32768;
        }
        add(&child->output[reader.which], chunk, got);
        ReleaseSRWLockExclusive(&child->lock);
        if (reader.which == 0) blood_win_wake_ui();
    }
    free(chunk);
    AcquireSRWLockExclusive(&child->lock);
    child->reading--;
    ReleaseSRWLockExclusive(&child->lock);
    blood_win_wake_ui();
    let_go(child);
    return 0;
}

/// Writes what's asked for, and notices the end of the child.
static DWORD WINAPI feed(void *arg) {
    Child *child = arg;
    HANDLE either[2] = {child->process, child->wake};
    for (;;) {
        DWORD what = WaitForMultipleObjects(2, either, FALSE, INFINITE);
        if (what == WAIT_OBJECT_0) break;
        AcquireSRWLockExclusive(&child->lock);
        Bytes todo = child->input;
        child->input = (Bytes){0};
        bool closing = child->closing;
        ReleaseSRWLockExclusive(&child->lock);
        for (size_t at = 0; at < todo.used && !closing;) {
            DWORD put = 0;
            if (!WriteFile(child->to, todo.data + at, (DWORD)min(todo.used - at, 65536), &put, NULL)) break;
            at += put;
        }
        free(todo.data);
        if (closing) break;
    }
    DWORD code = 0;
    // What it started goes with it, or its outputs would never end.
    TerminateJobObject(child->job, 1);
    GetExitCodeProcess(child->process, &code);
    AcquireSRWLockExclusive(&child->lock);
    child->exited = true;
    child->code = code;
    ReleaseSRWLockExclusive(&child->lock);
    blood_win_wake_ui();
    let_go(child);
    return 0;
}

static wchar_t *put_text(wchar_t *to, const wchar_t *text, size_t len) {
    memcpy(to, text, len * sizeof(wchar_t));
    return to + len;
}

/// Our own variables, with some of them different. Lines of NAME=value; PATH+=folder puts a folder in front.
static wchar_t *surroundings(const wchar_t *changes) {
    wchar_t *own = GetEnvironmentStringsW();
    size_t own_len = 0, change_len = wcslen(changes);
    while (own[own_len]) own_len += wcslen(own + own_len) + 1;
    wchar_t *out = calloc(own_len * 2 + change_len + 8, sizeof(wchar_t)), *to = out;
    for (wchar_t *each = own; out && *each; each += wcslen(each) + 1) {
        const wchar_t *value = wcschr(each + 1, L'=');
        size_t name = value ? (size_t)(value - each) : wcslen(each);
        const wchar_t *ahead = NULL;
        size_t ahead_len = 0;
        bool replaced = false;
        for (const wchar_t *line = changes; *line;) {
            const wchar_t *end = wcschr(line, L'\n');
            if (!end) end = line + wcslen(line);
            if (!_wcsnicmp(line, each, name) && line[name] == L'=') replaced = true;
            if (!_wcsnicmp(line, each, name) && line[name] == L'+' && line[name + 1] == L'=') {
                ahead = line + name + 2;
                ahead_len = (size_t)(end - ahead);
            }
            line = *end ? end + 1 : end;
        }
        if (replaced) continue;
        if (ahead_len && value) {
            to = put_text(to, each, name + 1);
            to = put_text(to, ahead, ahead_len);
            to = put_text(to, L";", 1);
            to = put_text(to, value + 1, wcslen(value));
        } else {
            to = put_text(to, each, wcslen(each) + 1);
        }
    }
    for (const wchar_t *line = changes; out && *line;) {
        const wchar_t *end = wcschr(line, L'\n'), *equals = wcschr(line, L'=');
        if (!end) end = line + wcslen(line);
        if (equals && equals < end && equals > line && equals[-1] != L'+') {
            to = put_text(to, line, (size_t)(end - line)) + 1;
        }
        line = *end ? end + 1 : end;
    }
    FreeEnvironmentStringsW(own);
    return out;
}

static wchar_t *wide(const uint8_t *text, size_t len) {
    int n = len ? MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, NULL, 0) : 0;
    wchar_t *out = calloc((size_t)n + 1, sizeof(wchar_t));
    if (out && n) MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, out, n);
    return out;
}

/// Starts a program: its command line, the folder it works in, what's different in its environment. A number for it, or
/// minus the error Windows gave.
int32_t rout_child_start(const uint8_t *line, size_t line_len, const uint8_t *folder, size_t folder_len, const uint8_t *changes, size_t changes_len) {
    int slot = 0;
    while (slot < MAX_CHILDREN && children[slot]) slot++;
    if (slot == MAX_CHILDREN) return -(int32_t)ERROR_TOO_MANY_OPEN_FILES;
    Child *child = calloc(1, sizeof *child);
    if (!child) return -(int32_t)ERROR_OUTOFMEMORY;
    SECURITY_ATTRIBUTES inherited = {.nLength = sizeof inherited, .bInheritHandle = TRUE};
    HANDLE theirs[3] = {0};
    bool ok = CreatePipe(&theirs[0], &child->to, &inherited, 1 << 16) && CreatePipe(&child->from[0], &theirs[1], &inherited, 1 << 16) &&
              CreatePipe(&child->from[1], &theirs[2], &inherited, 1 << 16);
    HANDLE ours[3] = {child->to, child->from[0], child->from[1]};
    for (int i = 0; i < 3; i++) if (ours[i]) SetHandleInformation(ours[i], HANDLE_FLAG_INHERIT, 0);

    // Only these three handles go along. Otherwise one agent would hold on to the pipes of another.
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(NULL, 1, 0, &size);
    STARTUPINFOEXW start = {.StartupInfo = {.cb = sizeof start, .dwFlags = STARTF_USESTDHANDLES, .hStdInput = theirs[0], .hStdOutput = theirs[1], .hStdError = theirs[2]}};
    start.lpAttributeList = malloc(size);
    bool listed = ok && start.lpAttributeList && InitializeProcThreadAttributeList(start.lpAttributeList, 1, 0, &size);
    ok = listed && UpdateProcThreadAttribute(start.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, theirs, sizeof theirs, NULL, NULL);

    wchar_t *command = wide(line, line_len), *place = wide(folder, folder_len), *differences = wide(changes, changes_len);
    wchar_t *variables = differences ? surroundings(differences) : NULL;
    PROCESS_INFORMATION made = {0};
    // A console without a window: whatever command line programs the agent runs share it, and none of them pops up.
    ok = ok && command && place && variables &&
         CreateProcessW(NULL, command, NULL, NULL, TRUE, CREATE_NO_WINDOW | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT,
                        variables, *place ? place : NULL, &start.StartupInfo, &made);
    DWORD error = ok ? 0 : GetLastError();
    if (listed) DeleteProcThreadAttributeList(start.lpAttributeList);
    free(start.lpAttributeList);
    free(command);
    free(place);
    free(differences);
    free(variables);
    for (int i = 0; i < 3; i++) if (theirs[i]) CloseHandle(theirs[i]);
    if (!ok) {
        for (int i = 0; i < 3; i++) if (ours[i]) CloseHandle(ours[i]);
        free(child);
        return -(int32_t)(error ? error : ERROR_GEN_FAILURE);
    }

    child->process = made.hProcess;
    child->job = CreateJobObjectW(NULL, NULL);
    child->wake = CreateEventW(NULL, FALSE, FALSE, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {.BasicLimitInformation = {.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK}};
    SetInformationJobObject(child->job, JobObjectExtendedLimitInformation, &limits, sizeof limits);
    AssignProcessToJobObject(child->job, made.hProcess);
    child->id = ++last_id;
    child->reading = 2;
    child->owners = 4;
    children[slot] = child;
    HANDLE threads[3] = {0};
    for (int i = 0; i < 2; i++) {
        Reader *reader = malloc(sizeof *reader);
        if (reader) *reader = (Reader){child, i};
        threads[i] = reader ? CreateThread(NULL, 0, read_output, reader, 0, NULL) : NULL;
    }
    threads[2] = CreateThread(NULL, 0, feed, child, 0, NULL);
    for (int i = 0; i < 3; i++) if (threads[i]) CloseHandle(threads[i]);
    ResumeThread(made.hThread);
    CloseHandle(made.hThread);
    return child->id;
}

static Child *find(int32_t id) {
    for (int i = 0; i < MAX_CHILDREN; i++) if (children[i] && children[i]->id == id) return children[i];
    return NULL;
}

/// Queues text for its input. Returns at once, however busy it is.
bool rout_child_write(int32_t id, const uint8_t *data, size_t len) {
    Child *child = find(id);
    if (!child || !len) return false;
    AcquireSRWLockExclusive(&child->lock);
    bool ok = !child->exited && add(&child->input, data, len);
    ReleaseSRWLockExclusive(&child->lock);
    SetEvent(child->wake);
    return ok;
}

/// Takes what it wrote since the last time: 0 its output, 1 its complaints. Less than `cap` means that was all.
uint64_t rout_child_read(int32_t id, int32_t which, uint8_t *out, size_t cap) {
    Child *child = find(id);
    if (!child || which < 0 || which > 1) return 0;
    AcquireSRWLockExclusive(&child->lock);
    Bytes *from = &child->output[which];
    size_t len = min(cap, from->used);
    if (len) {
        memcpy(out, from->data, len);
        memmove(from->data, from->data + len, from->used - len);
        from->used -= len;
    }
    ReleaseSRWLockExclusive(&child->lock);
    return len;
}

/// -1 while it runs or has something left to read, its exit code after that.
int64_t rout_child_ended(int32_t id) {
    Child *child = find(id);
    if (!child) return 0;
    AcquireSRWLockShared(&child->lock);
    bool over = child->exited && !child->reading && !child->output[0].used;
    int64_t code = child->code;
    ReleaseSRWLockShared(&child->lock);
    return over ? code : -1;
}

/// Ends it, and everything it started, and forgets it.
void rout_child_stop(int32_t id) {
    for (int i = 0; i < MAX_CHILDREN; i++) {
        Child *child = children[i];
        if (!child || child->id != id) continue;
        children[i] = NULL;
        AcquireSRWLockExclusive(&child->lock);
        child->closing = true;
        ReleaseSRWLockExclusive(&child->lock);
        SetEvent(child->wake);
        // The threads notice, each at its own pace, and the last one clears up.
        TerminateJobObject(child->job, 1);
        let_go(child);
        return;
    }
}
