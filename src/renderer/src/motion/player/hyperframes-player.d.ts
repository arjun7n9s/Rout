export { PreviewTiming } from '@hyperframes/core';

/**
 * Parent-frame media proxy subsystem.
 *
 * Maintains mirror copies of the iframe's timed `<audio>`/`<video>` elements
 * in the parent frame so that mobile browsers — which gate `el.play()` on user
 * activation in the *same* frame — can still produce audible output via proxies
 * the parent controls directly.
 *
 * See the class-level JSDoc on `HyperframesPlayer` for the full ownership model.
 */
interface ProxyEntry {
    el: HTMLMediaElement;
    start: number;
    duration: number;
    /** Where in the file the clip begins (`data-media-start`); the proxy plays `t - start + mediaStart`. */
    mediaStart: number;
    /**
     * The iframe media element this proxy mirrors, when adopted from the DOM.
     * Its `data-start`/`data-duration` are re-read each tick so live timeline
     * edits (trim/move) bound the proxy correctly. Null for URL-driven proxies.
     */
    source?: HTMLMediaElement | null;
    /** The offset behind the timeline (+) at the last drift sample; steering is only trusted when it stopped growing. */
    lastOffset?: number;
    /** Seconds a seek of this playing proxy takes to land (smoothed); a seek aims this far ahead so it lands on time. */
    seekLatency?: number;
    /** When the seek still landing was issued (ms); unset when none is pending. */
    seekIssuedAt?: number;
    /** The clip as the film named it (`parentCopyKey`), for a copy made from a sealed film's list. */
    listedKey?: string;
    /** Played from a decoded buffer by `ParentAudio`, so this element stays silent. */
    claimed?: boolean;
    mastered?: boolean;
}

type ShaderLoadingMode = "composition" | "player" | "none";

interface ControlsCallbacks {
    onPlay: () => void;
    onPause: () => void;
    onSeek: (fraction: number) => void;
    /** Scrub drag started (mousedown/touchstart on the scrubber). */
    onScrubStart?: () => void;
    /** Scrub drag ended (mouseup/touchend). */
    onScrubEnd?: () => void;
    onSpeedChange: (speed: number) => void;
    onMuteToggle: () => void;
    onVolumeChange: (volume: number) => void;
}
/** Default logarithmic speed presets — each step roughly doubles/halves. */
declare const SPEED_PRESETS: readonly [0.25, 0.5, 1, 1.5, 2, 4];
interface ControlsOptions {
    /** Speed presets shown in the menu. Defaults to SPEED_PRESETS. */
    speedPresets?: readonly number[];
    /**
     * When true, the volume controls (mute button + volume slider) are hidden so
     * the viewer cannot change the audio state. Backs the `audio-locked`
     * attribute on `<hyperframes-player>`, which enforces host-mandated silent
     * playback (e.g. a HyperFrames project embedded in a chat host). Toggleable
     * at runtime via the returned `setVolumeControlsHidden`.
     */
    audioLocked?: boolean;
}
declare function formatSpeed(speed: number): string;
declare function formatTime(seconds: number): string;

type ColorGradingTarget = string | {
    id?: string | null;
    hfId?: string | null;
    selector?: string | null;
    selectorIndex?: number | null;
};
type ColorGradingCompareState = {
    enabled: boolean;
    position?: number;
    softness?: number;
    lineWidth?: number;
};
declare class HyperframesPlayer extends HTMLElement {
    static get observedAttributes(): string[];
    private shadow;
    private container;
    private readonly sizer;
    private iframe;
    private posterEl;
    private controlsApi;
    private resizeObserver;
    private shaderLoader;
    private probe;
    private _ready;
    /** Bumped by every navigation, so a sealed load that resolves late shows nothing stale. */
    private _documentLoad;
    /** The URL a sealed srcdoc was fetched from, so its media resolve as they would by `src`. */
    private _srcdocUrl;
    private _pageRead;
    /** A sealed player's fetch answered a page it can't read (opaque, or carrying its own policy). */
    private _pageUnreadable;
    private _readyBeforeRuntime;
    private _readyDocument;
    private _awaitingLoad;
    private _documentId;
    private _leftDocumentId;
    private _leftDocumentUnknown;
    private _runtimeAnnounces;
    private _timelineHeldForLoad;
    private _connected;
    private _assetsReady;
    private _painted;
    private _pendingPlay;
    private _assetsGeneration;
    private _assetsLoadingShowTimer;
    private _bufferingShowTimer;
    private _currentTime;
    private _duration;
    private _paused;
    private _buffering;
    /** True while the user is dragging the scrubber — makes seek() play audio at the
     * playhead (audible scrub) instead of positioning it silently. */
    private _scrubbing;
    private _lastUpdateMs;
    private _volume;
    private _compositionWidth;
    private _compositionHeight;
    private _appliedAspectRatio;
    private _appliedFit;
    private _rescaleWarned;
    private _messageCallbacks;
    private _errorHeard;
    private readonly _errorStandIns;
    private readonly _errorStandInSet;
    private _directTimelineAdapter;
    private _directTimelineClock;
    private _parentTickRaf;
    private _media;
    private _parentAudio;
    private _parentAudioLoad;
    private _parentAudioGen;
    private _tapContext;
    private _scenes;
    private _runtimeFps;
    private _runtimeBridgeReady;
    private _runtimeAssetsReadyGeneration;
    private _runtimeData;
    private _runtimeDataRequestId;
    private _pendingRuntimeData;
    private _afterUpdate;
    private _videoSource;
    private _runtimeOwnsPlayRange;
    private _enteringRange;
    private _playSeq;
    private _awaitingPlaySeq;
    private _awaitingPlayUntilMs;
    private _awaitingPauseUntilMs;
    private _rangeClampReported;
    constructor();
    connectedCallback(): void;
    disconnectedCallback(): void;
    attributeChangedCallback(name: string, oldVal: string | null, val: string | null): void;
    private _applySandboxOriginPolicy;
    private _reloadForSandboxOriginPolicy;
    /**
     * The inner `<iframe>` rendering the composition. Use this when integrating
     * with tools that need `contentWindow` — `.contentWindow` on the
     * `<hyperframes-player>` element itself returns `null` (Shadow DOM).
     */
    get iframeElement(): HTMLIFrameElement;
    /** Scene list from the last-received runtime timeline message. Empty until
     *  the composition runtime fires its first "timeline" postMessage. */
    get scenes(): {
        id: string;
        start: number;
        duration: number;
    }[];
    play(): void;
    private _playsFrom;
    private _play;
    private _startDirectTimelineClock;
    pause(): void;
    stopMedia(): void;
    seek(timeInSeconds: number, options?: {
        keepPlaying?: boolean;
    }): void;
    setColorGrading(target: ColorGradingTarget, grading: unknown): void;
    clearColorGrading(target: ColorGradingTarget): void;
    setColorGradingCompare(target: ColorGradingTarget, compare: ColorGradingCompareState): void;
    clearColorGradingCompare(target: ColorGradingTarget): void;
    /** Retain and deliver structured runtime data through the shared runtime protocol. */
    setRuntimeData(channel: string, payload: unknown): void;
    clearRuntimeData(channel: string): void;
    get currentTime(): number;
    set currentTime(t: number);
    get duration(): number;
    /** The composition's width, from the runtime or the `width` attribute. */
    get compositionWidth(): number;
    /** The composition's height, from the runtime or the `height` attribute. */
    get compositionHeight(): number;
    get paused(): boolean;
    get ready(): boolean;
    /** True once every readiness input (media, compute, paint-and-idle) has
     *  settled or the wait timed out. Mirrors `assetsready`. Always true for
     *  cross-origin compositions, which the player has no DOM access to wait on. */
    get assetsReady(): boolean;
    /** True once assets are ready and the loading panel has finished fading out,
     *  so the document is what is on screen. Mirrors `painted`; resets per load. */
    get painted(): boolean;
    get playbackRate(): number;
    set playbackRate(r: number);
    get shaderCaptureScale(): number;
    set shaderCaptureScale(scale: number);
    get shaderLoading(): ShaderLoadingMode;
    set shaderLoading(mode: ShaderLoadingMode);
    get assetsLoadingUi(): "player" | "none";
    set assetsLoadingUi(mode: "player" | "none");
    get muted(): boolean;
    set muted(m: boolean);
    get audioLocked(): boolean;
    set audioLocked(locked: boolean);
    /**
     * Host renderers that strip unknown custom-element attributes before they
     * reach the DOM (observed on the Claude desktop Electron client) can defeat
     * `audio-locked` even when the host *intends* to lock audio. When we detect
     * such an environment, self-impose the same restriction the attribute would
     * apply. Web (browser) hosts preserve the attribute and don't need this.
     */
    private _isLockedHostEnvironment;
    /** True when audio playback must be locked: attribute OR host fallback. */
    private _isAudioLocked;
    private _isSlideshowPlayer;
    /**
     * A sealed film's audio, played here from decoded buffers where WebKit would start its elements late.
     * Its code loads on first need, so other players don't carry it; until then the film plays its own.
     */
    private _sealedAudio;
    /** A tap that lands before the audio code: Safari only lets a context sound when it is made in the tap. */
    private _openTapContext;
    private _loadParentAudio;
    /** Apply a change to the `muted` attribute: re-assert under an audio lock,
     *  else mute/unmute the media, sync the controls, and fire `volumechange`. */
    private _handleMutedChange;
    /**
     * Host-mandated silent playback (e.g. embedded in a chat host): force mute
     * and hide the volume controls so the viewer cannot turn sound on. Unlocking
     * only unhides the controls — it does not auto-unmute; callers manage `muted`
     * explicitly after unlocking.
     */
    private _applyAudioLock;
    get volume(): number;
    set volume(v: number);
    get disableClickToPlay(): boolean;
    set disableClickToPlay(disabled: boolean);
    get disableFullscreen(): boolean;
    set disableFullscreen(disabled: boolean);
    get loop(): boolean;
    set loop(l: boolean);
    /** Film time where range playback starts; null (no `range-start`) starts at 0. */
    get rangeStart(): number | null;
    set rangeStart(seconds: number | null);
    /** Film time where range playback ends or loops; null (no `range-end`) plays to the end.
     *  When it ends inside the film, `currentTime` at `ended` is inside its last frame, before this. */
    get rangeEnd(): number | null;
    set rangeEnd(seconds: number | null);
    private _readSeconds;
    private _writeSeconds;
    private _hasPlayRange;
    private _playRange;
    private _sendPlayRange;
    /** A new range or duration: the runtime gets the new end and the host hears of a clamp. With
     *  `park`, a paused player moves to the start and a playing one outside the range jumps there;
     *  a queued play() starts at the range start itself. */
    private _applyPlayRange;
    private _reportRangeClamp;
    private _moveIntoPlayRange;
    /** A `play-range` runtime jumps by itself and a player clock seeks without pausing; an older
     *  runtime is seeked and resumed, with no second `play` event. */
    private _jumpWhilePlaying;
    /** Where the player's own clock stops, and the time it then shows: mid last frame, since a video
     *  seeked onto a frame boundary can decode the frame before it. */
    private _clockStop;
    private _sendControl;
    private _deliverRuntimeData;
    private _deliverRuntimeDataClear;
    private _trySetRuntimeDataDirect;
    private _tryClearRuntimeDataDirect;
    private _replayRuntimeData;
    private _beginRuntimeDataDelivery;
    private _resolveRuntimeDataDelivery;
    private _rejectRuntimeDataDelivery;
    private _takeRuntimeDataDelivery;
    private _rejectAllRuntimeDataDeliveries;
    /**
     * Returns the iframe's contentDocument if same-origin and reachable,
     * otherwise null. Accessing contentDocument can throw on cross-origin
     * iframes — this swallows that as a clean null sentinel.
     */
    private _getSameOriginIframeDocument;
    private _setIframeMediaMuted;
    private _stopIframeMedia;
    /**
     * Replay current bridge state to the iframe runtime. Triggered when the
     * runtime announces `{type: "ready"}` — repairs the race where the parent
     * posts control messages before the iframe's bridge listener is installed
     * (warm-cache reloads, the Claude desktop Electron client, anywhere the
     * iframe finishes loading after we've already called `set-muted` etc).
     * Re-sending current state is idempotent — even at default values it just
     * confirms what the runtime would have done anyway.
     */
    private _replayBridgeState;
    private _sendDisplayScale;
    private _reloadShaderOptions;
    private _navigateSrc;
    /** A `type="video/..."` src plays in a `<video>`, unless `srcdoc` (which wins, as in an iframe)
     *  shows a composition. */
    private _wantsVideo;
    private _pauseForVideoSwitch;
    /** Paused here before the runtime hears it: a playing state it already sent must not undo this. */
    private _holdLocalPause;
    private _clearAwaitingPlay;
    private _loadSrc;
    /** Loads src in place of a sealed srcdoc this player may be showing. */
    private _writeSrcOverSrcdoc;
    private _navigateFrame;
    private _writeFrame;
    /** The frame shows `html`. A sealed frame gets the runtime as text, so it is shown once that loads. */
    private _showDocument;
    private _showSealedDocument;
    /**
     * A sealed frame cannot be reached once it loads, so a same-site composition without the runtime is
     * fetched and shown as srcdoc carrying it. One that brings its own, or that can't be read (no-cors: a
     * redirect off the site answers opaque, without a CORS error), loads by `src` as before, under its own headers.
     */
    private _showSealedSrc;
    private _loadVideo;
    private _teardownVideo;
    private _syncVideoAudio;
    private _onVideoReady;
    private _applyTimelineDuration;
    private _applyVideoSize;
    private _onVideoPlayRejected;
    private _moveToTime;
    private _trySyncSeek;
    private _withDirectTimeline;
    private _tryDirectTimelineSeek;
    private _tryDirectTimelinePlay;
    private _tryDirectTimelinePause;
    private _showPausedVideoTime;
    /**
     * Widget-frame RAF loop that sends "tick" postMessages to the composition
     * iframe on every frame. Used for the runtime bridge path so that animation
     * advances even when the composition iframe's own rAF is throttled by
     * Chromium (e.g. deeply nested cross-origin iframes in Electron / Claude desktop).
     * The runtime skips a tick seek only when that timeline time is already
     * rendered. Host ticks still advance a throttled iframe.
     */
    private _startParentTickClock;
    private _stopParentTickClock;
    private _onMessage;
    /** True for a message the document a host navigation left stamped; another stamp becomes the current document's. */
    private _fromLeftDocument;
    private _handleRuntimeMessage;
    private _createMessageCallbacks;
    private _onRuntimeTimelineReady;
    /** A sealed frame's length and size from its document, as the probe reads them; play waits for the runtime. */
    private _onStaticComposition;
    private _onProbeReady;
    private _syncDirectTimeline;
    private _applyProbeResult;
    /** Gates play() on composition readiness (media, compute, paint-and-idle),
     * bounded by ASSETS_READY_TIMEOUT_MS. The overlay is debounced by
     * ASSETS_LOADING_SHOW_DELAY_MS rather than shown the instant a wait
     * starts, since one is now pending on nearly every Play. */
    private _waitForAssetsReady;
    private _startAssetsLoadingOverlayTimer;
    private _setBuffering;
    private _hasPendingFirstFrameAssets;
    /** Timeout diagnostic. Re-scans since some assets may have resolved by
     *  now. Compute can cause the timeout, so it's reported too. A hidden
     *  document can starve paint-and-idle of frames for the full 8s — that's
     *  reported directly rather than inferred, since it can't be bounded. */
    private _warnStuckAssets;
    private _settleAssetsReady;
    /** Every host-driven navigation or teardown: the old document's handshake, asset wait and
     *  data deliveries end here. A queued play is the caller's, so only its owners clear it. */
    private _abandonComposition;
    private _releaseDocument;
    /** Abandons any in-flight asset wait — every `_ready = false` site calls
     *  this first, so a stale wait's settle can't apply to what comes next. */
    private _invalidateAssetsWait;
    private _clearAssetsLoadingShowTimer;
    private _dispatchReady;
    /** `ready` carries the first duration; later changes fire `durationchange`. */
    private _setDuration;
    private _setCompositionSize;
    /** Runs one update (a runtime message, a probe result), then the events and actions it raised,
     *  so every listener sees the whole update applied. */
    private _applyThenEmit;
    /** Runs `action` once the current update's events have fired (at once outside an update). */
    private _afterEvents;
    /** Autoplay, or a play() made before ready, decided after `ready`'s listeners had their turn. */
    private _playWhenWanted;
    /** Every event the player raises goes through here, so an update's events keep their order. */
    private _emit;
    private _emitError;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void;
    /** The one stand-in the DOM holds for an error listener: it marks the error heard, and leaves once, signal
     *  and capture to the browser. */
    private _heardBy;
    /** A composition from another origin than the page's: no player, sealed or not, can add the runtime to it. */
    private _filmFromAnotherSite;
    private _matchesAppliedFit;
    private _rescale;
    private _onIframeLoad;
    private _setupControls;
    get _audioOwner(): "parent" | "runtime";
    get _parentMedia(): ProxyEntry[];
    _mirrorParentMediaTime(t: number, opts?: {
        force?: boolean;
    }): void;
    _promoteToParentProxy(): void;
    _observeDynamicMedia(doc: Document): void;
}

export { type ColorGradingCompareState, type ColorGradingTarget, type ControlsCallbacks, type ControlsOptions, HyperframesPlayer, SPEED_PRESETS, type ShaderLoadingMode, formatSpeed, formatTime };
