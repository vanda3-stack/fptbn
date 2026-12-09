(function (root) {
    "use strict";

    // ontrack/ICE connected are signaling/transport events, not decoded video.
    // Only wait for a new frame after startup or a transport interruption.
    // A static shared screen may legitimately send no new frames for a while.
    function watchVideo(peer, video, {isCurrent, onFrame, onTimeout, timeout = 15000}) {
        let stopped = false, waiting = false, deadline, poll, frameCallback;
        let decoded = 0, checking = false;
        const current = () => !stopped && isCurrent();
        function seen() {
            if (!current() || !waiting || ["disconnected", "failed", "closed"].includes(peer.connectionState)) return;
            waiting = false;
            clearTimeout(deadline);
            peer.screenHasFrame = true;
            onFrame();
        }
        function requestFrame() {
            if (!current() || !video?.requestVideoFrameCallback) return;
            frameCallback = video.requestVideoFrameCallback(() => {
                seen();
                // Frame callbacks are needed only while waiting for recovery.
                if (waiting) requestFrame();
            });
        }
        async function check() {
            if (!current()) { stop(); return; }
            if (checking || typeof peer.getStats !== "function") return;
            checking = true;
            try {
                const report = await peer.getStats();
                if (!current()) return;
                let frames = 0;
                report.forEach(stat => {
                    if (stat.type === "inbound-rtp" && !stat.isRemote &&
                        (stat.kind === "video" || stat.mediaType === "video")) {
                        frames += stat.framesDecoded || 0;
                    }
                });
                if (frames > decoded) seen();
                decoded = frames;
            } catch (_) {
                // A closing peer or temporarily unavailable stats is harmless.
            } finally { checking = false; }
        }
        function wait() {
            if (!current()) return;
            waiting = true;
            peer.screenHasFrame = false;
            clearTimeout(deadline);
            if (frameCallback != null) video?.cancelVideoFrameCallback?.(frameCallback);
            requestFrame();
            const expired = () => {
                if (!current() || !waiting) return;
                onTimeout();
                if (current() && waiting) deadline = setTimeout(expired, timeout);
            };
            deadline = setTimeout(expired, timeout);
        }
        function stop() {
            stopped = true;
            clearTimeout(deadline);
            clearInterval(poll);
            if (frameCallback != null) video?.cancelVideoFrameCallback?.(frameCallback);
        }
        poll = setInterval(check, 1000);
        wait();
        return {wait, stop, check};
    }

    function negotiationId() {
        return root.crypto?.randomUUID?.() || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    }
    // Legacy clients omit the id; newer clients reject packets from old attempts.
    function matches(peer, data) {
        return !data.negotiationId || data.negotiationId === peer?.negotiationId;
    }
    const api = {watchVideo, negotiationId, matches};
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.FPTBNClassroomRTC = api;
})(typeof window === "object" ? window : globalThis);
