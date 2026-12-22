const socket = io({
    tryAllTransports: true,
    transports: [
        "websocket",
        "polling"
    ]
});


// =====================================================
// DOM
// =====================================================

const studentsBox =
    document.getElementById("students");

const empty =
    document.getElementById("empty");

const count =
    document.getElementById("count");

const shareTeacherButton =
    document.getElementById("shareTeacher");

const endClassButton =
    document.getElementById("endClass");

const teacherPreview =
    document.getElementById("teacherPreview");

const teacherShareBox =
    document.getElementById("teacherShareBox");


// =====================================================
// STATE
// =====================================================

// Peer dùng để nhận màn hình HS
const studentPeers =
    new Map();

// Peer dùng để gửi màn hình GV
const teacherPeers =
    new Map();

// Danh sách tên HS
const studentNames =
    new Map();
// Keep paused cards out of studentNames: it is also the WebRTC target list.
const pausedCards = new Map();

let teacherStream = null;


// =====================================================
// ICE QUEUE
// =====================================================

const pendingStudentIce =
    new Map();

const pendingTeacherIce =
    new Map();


// =====================================================
// RETRY
// =====================================================

const studentRetryTimers =
    new Map();

const studentRetryCounts =
    new Map();

const studentConnectTimeouts =
    new Map();

const MAX_RETRIES = 3;

const CONNECT_TIMEOUT = 15000;


// =====================================================
// WEBRTC CONFIG
// =====================================================

const rtcConfig = {

    iceServers: [

        // =========================================
        // STUN
        // =========================================

        {
            urls: [
                "stun:stun.l.google.com:19302",
                "stun:stun1.l.google.com:19302"
            ]
        },


        // =========================================
        // TURN
        // =========================================

        {
            urls: [

                "turn:103.82.26.166:3478?transport=udp",

                "turn:103.82.26.166:3478?transport=tcp"

            ],

            username:
                "fptbn",

            credential:
                "FPTBN2026Turn"
        }

    ],


    // Cho phép trình duyệt thử:
    //
    // host  = LAN
    // srflx = STUN
    // relay = TURN

    iceTransportPolicy:
        "all",


    // Chuẩn bị candidate sớm hơn

    iceCandidatePoolSize:
        4

};


// =====================================================
// SOCKET CONNECT
// =====================================================

socket.on(
    "connect",
    () => {

        console.log(
            "TEACHER CONNECTED:",
            socket.id
        );


        // teacher-login.js rejoins with the authenticated token and class.

    }
);


// =====================================================
// SOCKET DISCONNECT
// =====================================================

socket.on(
    "disconnect",
    reason => {

        // Rebuild WebRTC using the new socket ID after reconnection. Keep the
        // captured teacher screen and student cards so no one must start over.
        studentRetryTimers.forEach(clearTimeout);
        studentConnectTimeouts.forEach(clearTimeout);
        studentRetryTimers.clear(); studentConnectTimeouts.clear(); studentRetryCounts.clear();
        pendingStudentIce.clear(); pendingTeacherIce.clear();
        for (const peers of [studentPeers, teacherPeers]) {
            const previous = Array.from(peers.values());
            peers.clear();
            previous.forEach(peer => { try { peer.screenWatch?.stop(); if (peer.connectTimer) clearTimeout(peer.connectTimer); if (peer.retryTimer) clearTimeout(peer.retryTimer); peer.close(); } catch (_) {} });
        }
        for (const id of [...studentNames.keys(), ...pausedCards.keys()]) {
            showActivity(id, "");
            setStudentStatus(id, "Đang chờ kết nối lại", false);
        }

        console.warn(
            "TEACHER SOCKET DISCONNECTED:",
            reason
        );

    }
);


// =====================================================
// TEACHER READY
// =====================================================

socket.on(
    "teacher-ready",
    () => {

        console.log(
            "Teacher registered"
        );

    }
);


function examStudentLabel(student) {
    const originalClass = String(student?.originalClassCode || "").trim();
    const isMixedRoom = typeof activeTeacherClass !== "undefined" && ["EXAM", "CLB"].includes(activeTeacherClass);
    return isMixedRoom && originalClass ? student.name + " · " + originalClass : student.name;
}

function studentDeviceLabel(device, screenReady) {
    if (screenReady) return "";
    if (device === "iPad" || device === "iPhone") return device;
    if (device === "Máy tính bảng" || device === "Máy tính bảng Android") return "Tablet";
    return "";
}

function setStudentDeviceBadge(id, device, screenReady) {
    const badge = document.getElementById("student-device-" + id);
    if (!badge) return;
    const label = studentDeviceLabel(device, screenReady);
    badge.textContent = label;
    badge.hidden = !label;
}

function updateStudentCard(student, screenReady = student.screenReady) {
    const name = examStudentLabel(student);
    pausedCards.delete(student.id);
    studentNames.set(student.id, name);
    createStudentBox(student.id, name);
    showActivity(student.id, !screenReady && student.paperActive ? "paper" : "");
    setStudentDeviceBadge(student.id, student.device, screenReady);
    if (!screenReady && student.paperActive) {
        setStudentStatus(student.id, "Trực tuyến", false);
    } else if (studentDeviceLabel(student.device, screenReady)) {
        setStudentStatus(student.id, "⚪ Chưa chia sẻ", false);
    }
}

function showActivity(id, mode) {
    const card = document.getElementById("student-" + id);
    if (!card) return;
    card.classList.remove("paper-active", "waiting-connection");
    card.querySelector(".student-activity")?.remove();
    if (!mode) return;
    const paper = mode === "paper";
    card.classList.remove("expanded");
    card.classList.add(paper ? "paper-active" : "waiting-connection");
    const panel = document.createElement("div");
    panel.className = "student-activity";
    const title = document.createElement("strong");
    title.textContent = paper ? "Đề cương để in" : "Tạm mất kết nối";
    const detail = document.createElement("span");
    detail.textContent = paper
        ? (pausedCards.has(id) ? "Đang kết nối lại lớp" : "Chưa chia sẻ màn hình")
        : "Đang chờ kết nối lại";
    panel.append(title, detail);
    card.append(panel);
}

function showPausedStudent(student) {
    const {id, paperActive} = student;
    if (studentNames.has(id)) removeStudent(id);
    pausedCards.set(id, Boolean(paperActive));
    createStudentBox(id, examStudentLabel(student));
    setStudentDeviceBadge(id, student.device, false);
    setStudentStatus(id, paperActive ? "Trực tuyến" : "Gián đoạn", false);
    showActivity(id, paperActive ? "paper" : "paused");
    updateCount();
}

// =====================================================
// DANH SÁCH HS HIỆN TẠI
// =====================================================

socket.on("student-connection-paused", showPausedStudent);
socket.on("student-paper", student => {
    if (student.connectionPaused) showPausedStudent(student);
    else if (studentNames.has(student.id) && !student.screenReady) {
        updateStudentCard(student);
        if (!student.paperActive) setStudentStatus(student.id, "⚪ Chưa chia sẻ", false);
    }
});
socket.on("student-removed", ({id}) => removeStudent(id));

socket.on(
    "student-list",
    list => {

        console.log(
            "STUDENT LIST:",
            list
        );


        const present = new Set(list.map(student => student.id));
        for (const id of [...studentNames.keys(), ...pausedCards.keys()]) {
            if (!present.has(id)) removeStudent(id);
        }

        list.forEach(
            student => {
                if (student.connectionPaused) return showPausedStudent(student);
                updateStudentCard(student);

                // =====================================
                // HS ĐÃ SHARE
                // =====================================

                if (
                    student.screenReady
                ) {

                    connectToStudent(
                        student.id
                    );

                }


                // =====================================
                // GV ĐANG SHARE
                // -> gửi luôn cho HS mới
                // =====================================

                if (
                    teacherStream
                ) {

                    sendTeacherScreen(
                        student.id
                    );

                }

            }
        );


        updateCount();

    }
);


// =====================================================
// HS VÀO LỚP
// =====================================================

socket.on(
    "student-joined",
    data => {

        console.log(
            "Student joined:",
            data
        );


        if (data.replacesId) removeStudent(data.replacesId);

        updateStudentCard(data, false);

        updateCount();


        // =============================================
        // NẾU GV ĐANG SHARE
        // =============================================

        if (
            teacherStream
        ) {

            sendTeacherScreen(
                data.id
            );

        }

    }
);


// =====================================================
// MÀN HÌNH HS READY
// =====================================================

socket.on(
    "student-screen-ready",
    data => {

        console.log(
            "SCREEN READY:",
            data
        );


        updateStudentCard(data, true);

        updateCount();


        // =============================================
        // RESET RETRY
        // =============================================

        if (!studentPeers.has(data.id)) {
            clearStudentRetry(data.id);
            studentRetryCounts.set(data.id, 0);
        }

        connectToStudent(
            data.id
        );

    }
);


// =====================================================
// CONNECT TO STUDENT
// =====================================================

async function connectToStudent(studentId, isRetry = false) {
    if (!socket.connected || !studentNames.has(studentId)) return;
    const existing = studentPeers.get(studentId);
    // student-list and screen-ready can describe the same live capture.
    if (!isRetry && existing && !["failed", "closed"].includes(existing.connectionState)) return;
    clearStudentRetry(studentId);
    closeStudentPeer(studentId);
    clearConnectTimeout(studentId);
    pendingStudentIce.set(studentId, []);
    const peer = new RTCPeerConnection(rtcConfig);
    peer.negotiationId = FPTBNClassroomRTC.negotiationId();
    studentPeers.set(studentId, peer);
    const current = () => studentPeers.get(studentId) === peer;
    setStudentStatus(studentId, "🟡 Đang kết nối", false);
    peer.addTransceiver("video", {direction: "recvonly"});
    peer.ontrack = event => {
        if (!current()) return;
        const video = document.getElementById("video-" + studentId);
        if (!video) return;
        video.srcObject = event.streams?.[0] || new MediaStream([event.track]);
        video.play().catch(error => console.warn("VIDEO PLAY:", error));
        peer.screenWatch?.stop();
        peer.screenWatch = FPTBNClassroomRTC.watchVideo(peer, video, {
            isCurrent: current,
            onFrame: () => {
                clearConnectTimeout(studentId);
                clearStudentRetry(studentId);
                studentRetryCounts.set(studentId, 0);
                setStudentStatus(studentId, "🟢 Đang xem", true);
            },
            onTimeout: () => scheduleStudentRetry(studentId, 1000)
        });
        setStudentStatus(studentId, "🟡 Đang chờ hình đầu tiên", false);
    };
    peer.onicecandidate = event => {
        if (current() && event.candidate && socket.connected) {
            socket.emit("webrtc-ice", {target: studentId, type: "student-screen",
                negotiationId: peer.negotiationId, candidate: event.candidate});
        }
    };
    peer.onconnectionstatechange = () => {
        if (!current()) return;
        const state = peer.connectionState;
        if (state === "connected") {
            // Cancel a transient-disconnect retry, but keep the first-frame deadline.
            clearStudentRetry(studentId);
            if (!peer.screenHasFrame && !studentConnectTimeouts.has(studentId)) startConnectTimeout(studentId, peer);
            setStudentStatus(studentId, peer.screenHasFrame ? "🟢 Đang xem" : "🟡 Đã kết nối • Đang chờ hình", !!peer.screenHasFrame);
        } else if (state === "disconnected") {
            peer.screenWatch?.wait();
            setStudentStatus(studentId, "🟡 Mạng gián đoạn • Đang khôi phục", false);
            scheduleStudentRetry(studentId, 8000);
        } else if (state === "failed") {
            setStudentStatus(studentId, "🟡 Kết nối lỗi • Đang khôi phục", false);
            scheduleStudentRetry(studentId, 1000);
        }
    };
    try {
        const offer = await peer.createOffer();
        if (!current()) return;
        await peer.setLocalDescription(offer);
        if (!current() || !socket.connected) return;
        socket.emit("webrtc-offer", {target: studentId, type: "student-screen",
            negotiationId: peer.negotiationId, sdp: peer.localDescription});
        startConnectTimeout(studentId, peer);
    } catch (error) {
        if (!current()) return;
        console.warn("STUDENT OFFER:", error);
        scheduleStudentRetry(studentId, 1500);
    }
}

// A transport or ontrack event alone must never cancel this deadline.
function startConnectTimeout(studentId, peer) {
    clearConnectTimeout(studentId);
    const timer = setTimeout(() => {
        if (studentPeers.get(studentId) !== peer || peer.screenHasFrame) return;
        setStudentStatus(studentId, "🟡 Chưa nhận được hình • Đang thử lại", false);
        scheduleStudentRetry(studentId, 1000);
    }, CONNECT_TIMEOUT);
    studentConnectTimeouts.set(studentId, timer);
}

function clearConnectTimeout(
    studentId
) {

    const timer =
        studentConnectTimeouts.get(
            studentId
        );


    if (
        timer
    ) {

        clearTimeout(
            timer
        );

    }


    studentConnectTimeouts.delete(
        studentId
    );

}


// =====================================================
// RETRY STUDENT
// =====================================================

function scheduleStudentRetry(
    studentId,
    delay = 2000
) {

    // =============================================
    // HS KHÔNG CÒN TRONG LỚP
    // =============================================

    if (
        !studentNames.has(
            studentId
        )
    ) {

        return;

    }


    // =============================================
    // ĐÃ CÓ TIMER RETRY
    // =============================================

    if (
        studentRetryTimers.has(
            studentId
        )
    ) {

        return;

    }


    clearConnectTimeout(
        studentId
    );


    const current =
        studentRetryCounts.get(
            studentId
        ) || 0;


    // Keep trying slowly while the student is still sharing; never get stuck
    // permanently after three unsuccessful attempts. Jitter avoids a class-wide burst.
    if (current >= MAX_RETRIES) delay = 20000 + Math.floor(Math.random() * 5000);

    const next =
        current + 1;


    studentRetryCounts.set(
        studentId,
        next
    );


    setStudentStatus(
        studentId,
        "🟡 Kết nối lại " +
            next +
            " • Đang khôi phục",
        false
    );


    // =============================================
    // TIMER
    // =============================================

    const timer =
        setTimeout(
            () => {

                studentRetryTimers.delete(
                    studentId
                );


                if (
                    !studentNames.has(
                        studentId
                    )
                ) {

                    return;

                }


                console.log(
                    "RETRY STUDENT:",
                    studentId,
                    next
                );


                connectToStudent(
                    studentId,
                    true
                );

            },
            delay
        );


    studentRetryTimers.set(
        studentId,
        timer
    );

}


// =====================================================
// CLEAR RETRY
// =====================================================

function clearStudentRetry(
    studentId
) {

    const timer =
        studentRetryTimers.get(
            studentId
        );


    if (
        timer
    ) {

        clearTimeout(
            timer
        );

    }


    studentRetryTimers.delete(
        studentId
    );

}


// =====================================================
// GV CHIA SẺ MÀN HÌNH
// =====================================================

shareTeacherButton.addEventListener(
    "click",
    async () => {

        // =============================================
        // ĐANG SHARE -> STOP
        // =============================================

        if (
            teacherStream
        ) {

            stopTeacherShare();

            return;

        }


        try {

            teacherStream =
                await navigator
                    .mediaDevices
                    .getDisplayMedia({

                        video: {

                            width: {
                                ideal:
                                    1280
                            },

                            height: {
                                ideal:
                                    720
                            },

                            frameRate: {
                                ideal:
                                    10,
                                max:
                                    12
                            }

                        },

                        audio:
                            false

                    });


            // =========================================
            // PREVIEW
            // =========================================

            teacherPreview.srcObject =
                teacherStream;


            teacherPreview
                .play()
                .catch(() => {});


            teacherShareBox
                .classList
                .add(
                    "active"
                );


            shareTeacherButton
                .classList
                .add(
                    "active"
                );


            shareTeacherButton.textContent =
                "⏹ Dừng chia sẻ";


            // =========================================
            // BÁO SERVER
            // =========================================

            socket.emit(
                "teacher-share-started"
            );


            // =========================================
            // GỬI CHO TẤT CẢ HS
            // =========================================

            for (
                const studentId
                of studentNames.keys()
            ) {

                await sendTeacherScreen(
                    studentId
                );

            }


            // =========================================
            // GV STOP TỪ CHROME
            // =========================================

            const track =
                teacherStream
                    .getVideoTracks()[0];


            track.addEventListener(
                "ended",
                () => {

                    stopTeacherShare();

                }
            );


        } catch (error) {

            console.error(
                "Teacher share error:",
                error
            );

        }

    }
);


// =====================================================
// SEND TEACHER SCREEN TO STUDENT
// =====================================================

async function sendTeacherScreen(studentId, isRetry = false, attempt = 0) {
    if (!socket.connected || !teacherStream?.active || !studentNames.has(studentId)) return;
    const existing = teacherPeers.get(studentId);
    if (!isRetry && existing && !["failed", "closed"].includes(existing.connectionState)) return;
    closeTeacherPeer(studentId);
    pendingTeacherIce.set(studentId, []);
    const peer = new RTCPeerConnection(rtcConfig);
    peer.negotiationId = FPTBNClassroomRTC.negotiationId();
    peer.recoveryAttempt = attempt;
    teacherPeers.set(studentId, peer);
    const current = () => teacherPeers.get(studentId) === peer;
    teacherStream.getTracks().forEach(track => peer.addTrack(track, teacherStream));
    peer.onicecandidate = event => {
        if (current() && event.candidate && socket.connected) {
            socket.emit("webrtc-ice", {target: studentId, type: "teacher-screen",
                negotiationId: peer.negotiationId, candidate: event.candidate});
        }
    };
    peer.onconnectionstatechange = () => {
        if (!current()) return;
        if (peer.connectionState === "connected") {
            clearTimeout(peer.connectTimer);
            clearTimeout(peer.retryTimer);
            peer.retryTimer = null;
        } else if (peer.connectionState === "disconnected") {
            scheduleTeacherRetry(studentId, peer, 8000);
        } else if (peer.connectionState === "failed") {
            scheduleTeacherRetry(studentId, peer, 1000);
        }
    };
    try {
        const offer = await peer.createOffer();
        if (!current()) return;
        await peer.setLocalDescription(offer);
        if (!current() || !socket.connected) return;
        socket.emit("webrtc-offer", {target: studentId, type: "teacher-screen",
            negotiationId: peer.negotiationId, sdp: peer.localDescription});
        peer.connectTimer = setTimeout(() => {
            if (current() && peer.connectionState !== "connected") scheduleTeacherRetry(studentId, peer, 1000);
        }, CONNECT_TIMEOUT);
    } catch (error) {
        if (current()) scheduleTeacherRetry(studentId, peer, 1500);
        console.warn("TEACHER OFFER:", error);
    }
}

function scheduleTeacherRetry(studentId, peer, delay = 1000) {
    if (teacherPeers.get(studentId) !== peer || peer.retryTimer || !teacherStream?.active || !socket.connected) return;
    clearTimeout(peer.connectTimer);
    if (peer.recoveryAttempt >= MAX_RETRIES) delay = 20000 + Math.floor(Math.random() * 5000);
    peer.retryTimer = setTimeout(() => {
        peer.retryTimer = null;
        if (teacherPeers.get(studentId) === peer) sendTeacherScreen(studentId, true, peer.recoveryAttempt + 1);
    }, delay);
}

socket.on("webrtc-retry", data => {
    if (data?.type !== "teacher-screen") return;
    const peer = teacherPeers.get(data.from);
    if (peer && FPTBNClassroomRTC.matches(peer, data)) scheduleTeacherRetry(data.from, peer);
});

// =====================================================
// NHẬN ANSWER
// =====================================================

socket.on(
    "webrtc-answer",
    async data => {

        let peer =
            null;

        let queueMap =
            null;


        // =============================================
        // HS -> GV
        // =============================================

        if (
            data.type ===
            "student-screen"
        ) {

            peer =
                studentPeers.get(
                    data.from
                );


            queueMap =
                pendingStudentIce;

        }


        // =============================================
        // GV -> HS
        // =============================================

        else if (
            data.type ===
            "teacher-screen"
        ) {

            peer =
                teacherPeers.get(
                    data.from
                );


            queueMap =
                pendingTeacherIce;

        }


        if (
            !peer
        ) {

            console.warn(
                "ANSWER BUT PEER MISSING:",
                data.from,
                data.type
            );


            return;

        }


        if (!FPTBNClassroomRTC.matches(peer, data) || peer.signalingState !== "have-local-offer") return;

        try {

            // =========================================
            // SET REMOTE DESCRIPTION
            // =========================================

            await peer
                .setRemoteDescription(
                    data.sdp
                );


            console.log(
                "REMOTE DESCRIPTION SET:",
                data.from,
                data.type
            );


            // =========================================
            // FLUSH ICE QUEUE
            // =========================================

            const peers = data.type === "student-screen" ? studentPeers : teacherPeers;
            if (peers.get(data.from) !== peer) return;
            const candidates =
                queueMap.get(
                    data.from
                ) || [];


            console.log(
                "FLUSH ICE:",
                data.from,
                data.type,
                candidates.length
            );


            queueMap.set(data.from, []);
            for (
                const candidate
                of candidates
            ) {
                if (peers.get(data.from) !== peer) return;

                try {

                    await peer
                        .addIceCandidate(
                            candidate
                        );


                } catch (error) {

                    console.warn(
                        "QUEUED ICE ERROR:",
                        data.from,
                        error
                    );

                }

            }


        } catch (error) {

            console.error(
                "ANSWER ERROR:",
                data.from,
                data.type,
                error
            );

        }

    }
);


// =====================================================
// NHẬN ICE
// =====================================================

socket.on(
    "webrtc-ice",
    async data => {

        if (
            !data ||
            !data.candidate
        ) {

            return;

        }


        let peer =
            null;

        let queueMap =
            null;


        // =============================================
        // HS -> GV
        // =============================================

        if (
            data.type ===
            "student-screen"
        ) {

            peer =
                studentPeers.get(
                    data.from
                );


            queueMap =
                pendingStudentIce;

        }


        // =============================================
        // GV -> HS
        // =============================================

        else if (
            data.type ===
            "teacher-screen"
        ) {

            peer =
                teacherPeers.get(
                    data.from
                );


            queueMap =
                pendingTeacherIce;

        }


        if (!queueMap || (peer && !FPTBNClassroomRTC.matches(peer, data))) {

            return;

        }


        // =============================================
        // PEER CHƯA CÓ HOẶC SDP CHƯA SET
        // =============================================

        if (
            !peer ||
            !peer.remoteDescription
        ) {

            if (
                !queueMap.has(
                    data.from
                )
            ) {

                queueMap.set(
                    data.from,
                    []
                );

            }


            queueMap
                .get(
                    data.from
                )
                .push(
                    data.candidate
                );


            console.log(
                "QUEUE ICE:",
                data.from,
                data.type,
                queueMap.get(
                    data.from
                ).length
            );


            return;

        }


        // =============================================
        // ADD ICE
        // =============================================

        try {

            await peer
                .addIceCandidate(
                    data.candidate
                );


        } catch (error) {

            console.error(
                "ICE ERROR:",
                data.from,
                data.type,
                error
            );

        }

    }
);


// =====================================================
// STOP TEACHER SHARE
// =====================================================

function stopTeacherShare() {

    // =============================================
    // STOP TRACK
    // =============================================

    if (
        teacherStream
    ) {

        teacherStream
            .getTracks()
            .forEach(
                track => {

                    track.stop();

                }
            );


        teacherStream =
            null;

    }


    // =============================================
    // PREVIEW
    // =============================================

    teacherPreview.srcObject =
        null;


    teacherShareBox
        .classList
        .remove(
            "active"
        );


    shareTeacherButton
        .classList
        .remove(
            "active"
        );


    shareTeacherButton.textContent =
        "🖥 Chia sẻ màn hình";


    // =============================================
    // CLOSE PEERS
    // =============================================

    teacherPeers.forEach(
        peer => {

            try {

                peer.screenWatch?.stop();
                if (peer.connectTimer) clearTimeout(peer.connectTimer);
                if (peer.retryTimer) clearTimeout(peer.retryTimer);
                peer.close();

            } catch (_) {}

        }
    );


    teacherPeers.clear();


    pendingTeacherIce.clear();


    // =============================================
    // SERVER
    // =============================================

    socket.emit(
        "teacher-share-stopped"
    );

}


// =====================================================
// HS RỜI LỚP
// =====================================================

socket.on(
    "student-left",
    data => {

        const name =
            data.name ||
            studentNames.get(
                data.id
            ) ||
            "Học sinh";


        console.log(
            "STUDENT LEFT:",
            name,
            data.id
        );


        // =============================================
        // THÔNG BÁO
        // =============================================

        showStudentLeftAlert(
            name
        );


        // =============================================
        // REMOVE
        // =============================================

        removeStudent(
            data.id
        );

    }
);


// =====================================================
// HS DỪNG SHARE
// =====================================================

socket.on(
    "student-screen-stopped",
    data => {

        setStudentDeviceBadge(data.id, data.device, false);
        closeStudentPeer(
            data.id
        );


        clearStudentRetry(
            data.id
        );


        clearConnectTimeout(
            data.id
        );


        studentRetryCounts.set(
            data.id,
            0
        );


        setStudentStatus(
            data.id,
            "🔴 Dừng chia sẻ",
            false
        );

    }
);


// =====================================================
// CREATE STUDENT BOX
// =====================================================

function createStudentBox(
    id,
    name
) {

    // =============================================
    // CARD ĐÃ TỒN TẠI
    // =============================================

    if (
        document.getElementById(
            "student-" + id
        )
    ) {

        return;

    }


    empty.style.display =
        "none";


    const div =
        document.createElement(
            "div"
        );


    div.className =
        "student";


    div.id =
        "student-" + id;


    // =============================================
    // HEADER
    // =============================================

    const title =
        document.createElement(
            "div"
        );


    title.className =
        "student-title";


    const nameBox =
        document.createElement(
            "span"
        );


    const nameText = document.createElement("span");
    nameText.className = "student-name-text";
    nameText.textContent = "👤 " + name;
    const deviceBadge = document.createElement("span");
    deviceBadge.className = "student-device-label";
    deviceBadge.id = "student-device-" + id;
    deviceBadge.hidden = true;
    nameBox.append(nameText, deviceBadge);


    const status =
        document.createElement(
            "span"
        );


    status.id =
        "status-" + id;


    status.className =
        "student-status";


    status.textContent =
        "🟡 Đang kết nối";


    title.appendChild(
        nameBox
    );


    title.appendChild(
        status
    );


    // =============================================
    // VIDEO
    // =============================================

    const video =
        document.createElement(
            "video"
        );


    video.id =
        "video-" + id;


    video.autoplay =
        true;


    video.playsInline =
        true;


    video.muted =
        true;


    // =============================================
    // APPEND
    // =============================================

    div.appendChild(
        title
    );


    div.appendChild(
        video
    );


    // =============================================
    // CLICK PHÓNG TO
    // =============================================

    div.addEventListener(
        "click",
        () => {
            if (pausedCards.has(id) || div.classList.contains("paper-active")) return;

            const willExpand =
                !div.classList.contains(
                    "expanded"
                );


            // Chỉ cho phép một HS ở chế độ Focus.
            document
                .querySelectorAll(
                    ".student.expanded"
                )
                .forEach(
                    card => {

                        if (
                            card !== div
                        ) {

                            card.classList.remove(
                                "expanded"
                            );


                            const otherId =
                                card.id.replace(
                                    "student-",
                                    ""
                                );


                            socket.emit(
                                "student-quality",
                                {
                                    target:
                                        otherId,

                                    mode:
                                        "grid"
                                }
                            );

                        }

                    }
                );


            div.classList.toggle(
                "expanded",
                willExpand
            );


            socket.emit(
                "student-quality",
                {
                    target:
                        id,

                    mode:
                        willExpand
                            ? "focus"
                            : "grid"
                }
            );


            if (studentPeers.get(id)?.screenHasFrame) {
                setStudentStatus(id, willExpand ? "🔎 Focus • HD" : "🟢 Đang xem", true);
            }

        }
    );


    studentsBox.appendChild(
        div
    );

}


// =====================================================
// STATUS STUDENT
// =====================================================

function setStudentStatus(
    id,
    text,
    connected
) {

    const card =
        document.getElementById(
            "student-" + id
        );


    const status =
        document.getElementById(
            "status-" + id
        );


    if (
        status
    ) {

        status.textContent =
            text;

    }


    if (
        card
    ) {

        card.classList.toggle(
            "connected",
            connected
        );

    }

}


// =====================================================
// REMOVE STUDENT
// =====================================================

function removeStudent(
    id
) {
    pausedCards.delete(id);

    // =============================================
    // CLEAR TIMER
    // =============================================

    clearStudentRetry(
        id
    );


    clearConnectTimeout(
        id
    );


    // =============================================
    // DELETE STATE
    // =============================================

    studentRetryCounts.delete(
        id
    );


    pendingStudentIce.delete(
        id
    );


    pendingTeacherIce.delete(
        id
    );


    // =============================================
    // CLOSE PEERS
    // =============================================

    closeStudentPeer(
        id
    );


    closeTeacherPeer(
        id
    );


    // =============================================
    // DELETE NAME
    // =============================================

    studentNames.delete(
        id
    );


    // =============================================
    // REMOVE CARD
    // =============================================

    const element =
        document.getElementById(
            "student-" + id
        );


    if (
        element
    ) {

        element.remove();

    }


    updateCount();


    if (
        studentNames.size + pausedCards.size ===
        0
    ) {

        empty.style.display =
            "block";

    }

}


// =====================================================
// CLOSE STUDENT PEER
// =====================================================

function closeStudentPeer(
    id
) {

    const peer =
        studentPeers.get(
            id
        );


    if (
        !peer
    ) {

        return;

    }


    // Xóa khỏi map trước.
    // Callback của peer cũ sẽ không retry nhầm.

    studentPeers.delete(
        id
    );


    try {

        peer.ontrack =
            null;


        peer.onicecandidate =
            null;


        peer.oniceconnectionstatechange =
            null;


        peer.onconnectionstatechange =
            null;


        peer.screenWatch?.stop();
        if (peer.connectTimer) clearTimeout(peer.connectTimer);
        if (peer.retryTimer) clearTimeout(peer.retryTimer);
        peer.close();


    } catch (error) {

        console.log(
            "Close student peer:",
            error
        );

    }

}


// =====================================================
// CLOSE TEACHER PEER
// =====================================================

function closeTeacherPeer(
    id
) {

    const peer =
        teacherPeers.get(
            id
        );


    if (
        !peer
    ) {

        return;

    }


    teacherPeers.delete(
        id
    );


    try {

        peer.onicecandidate =
            null;


        peer.onconnectionstatechange =
            null;


        peer.screenWatch?.stop();
        if (peer.connectTimer) clearTimeout(peer.connectTimer);
        if (peer.retryTimer) clearTimeout(peer.retryTimer);
        peer.close();


    } catch (error) {

        console.log(
            "Close teacher peer:",
            error
        );

    }

}


// =====================================================
// UPDATE COUNT
// =====================================================

function updateCount() {
    const online = studentNames.size + [...pausedCards.values()].filter(Boolean).length;
    count.textContent = online + " học sinh";

}


// =====================================================
// CẢNH BÁO HS RỜI LỚP
// =====================================================

function showStudentLeftAlert(
    name
) {

    let container =
        document.getElementById(
            "studentAlerts"
        );


    // =============================================
    // FALLBACK
    // =============================================

    if (
        !container
    ) {

        container =
            document.createElement(
                "div"
            );


        container.id =
            "studentAlerts";


        container.style.position =
            "fixed";

        container.style.top =
            "82px";

        container.style.right =
            "18px";

        container.style.width =
            "330px";

        container.style.maxWidth =
            "calc(100vw - 36px)";

        container.style.zIndex =
            "10000";

        container.style.display =
            "flex";

        container.style.flexDirection =
            "column";

        container.style.gap =
            "8px";

        container.style.pointerEvents =
            "none";


        document.body.appendChild(
            container
        );

    }


    // =============================================
    // ALERT BOX
    // =============================================

    const alertBox =
        document.createElement(
            "div"
        );


    alertBox.className =
        "student-alert";


    // =============================================
    // FALLBACK STYLE
    // =============================================

    alertBox.style.padding =
        "13px 15px";

    alertBox.style.color =
        "#ffffff";

    alertBox.style.background =
        "#7f1d1d";

    alertBox.style.border =
        "1px solid #ef4444";

    alertBox.style.borderRadius =
        "10px";

    alertBox.style.boxShadow =
        "0 10px 30px rgba(0,0,0,.45)";

    alertBox.style.transition =
        "all .4s ease";


    // =============================================
    // TITLE
    // =============================================

    const title =
        document.createElement(
            "div"
        );


    title.textContent =
        "⚠️ Học sinh đã rời lớp";


    title.style.fontWeight =
        "700";

    title.style.fontSize =
        "14px";

    title.style.color =
        "#fecaca";

    title.style.marginBottom =
        "5px";


    // =============================================
    // NAME
    // =============================================

    const student =
        document.createElement(
            "div"
        );


    student.textContent =
        name;


    student.style.fontSize =
        "15px";

    student.style.fontWeight =
        "700";

    student.style.marginBottom =
        "3px";


    // =============================================
    // DESCRIPTION
    // =============================================

    const description =
        document.createElement(
            "div"
        );


    description.textContent =
        "Đã đóng tab hoặc mất kết nối.";


    description.style.fontSize =
        "12px";

    description.style.color =
        "#fee2e2";


    // =============================================
    // APPEND
    // =============================================

    alertBox.appendChild(
        title
    );


    alertBox.appendChild(
        student
    );


    alertBox.appendChild(
        description
    );


    container.appendChild(
        alertBox
    );


    // =============================================
    // AUTO REMOVE
    // =============================================

    setTimeout(
        () => {

            alertBox.style.opacity =
                "0";


            alertBox.style.transform =
                "translateX(30px)";


            setTimeout(
                () => {

                    alertBox.remove();

                },
                400
            );

        },
        8000
    );

}


// =====================================================
// KẾT THÚC LỚP
// =====================================================

endClassButton.addEventListener(
    "click",
    () => {

        if (!socket.connected) {
            alert("Đang mất kết nối. Vui lòng chờ kết nối lại trước khi kết thúc lớp.");
            return;
        }

        const ok =
            confirm(
                "Kết thúc lớp học?"
            );


        if (
            !ok
        ) {

            return;

        }


        // =============================================
        // STOP GV SHARE
        // =============================================

        if (
            teacherStream
        ) {

            stopTeacherShare();

        }


        // =============================================
        // CLEAR RETRY
        // =============================================

        studentRetryTimers.forEach(
            timer => {

                clearTimeout(
                    timer
                );

            }
        );


        studentRetryTimers.clear();


        // =============================================
        // CLEAR CONNECT TIMEOUT
        // =============================================

        studentConnectTimeouts.forEach(
            timer => {

                clearTimeout(
                    timer
                );

            }
        );


        studentConnectTimeouts.clear();


        studentRetryCounts.clear();


        pendingStudentIce.clear();

        pendingTeacherIce.clear();


        // =============================================
        // CLOSE STUDENT PEERS
        // =============================================

        studentPeers.forEach(
            peer => {

                try {

                    peer.screenWatch?.stop();
                    if (peer.connectTimer) clearTimeout(peer.connectTimer);
                    if (peer.retryTimer) clearTimeout(peer.retryTimer);
                    peer.close();

                } catch (_) {}

            }
        );


        // =============================================
        // CLOSE TEACHER PEERS
        // =============================================

        teacherPeers.forEach(
            peer => {

                try {

                    peer.screenWatch?.stop();
                    if (peer.connectTimer) clearTimeout(peer.connectTimer);
                    if (peer.retryTimer) clearTimeout(peer.retryTimer);
                    peer.close();

                } catch (_) {}

            }
        );


        studentPeers.clear();

        teacherPeers.clear();

        studentNames.clear();
        pausedCards.clear();


        // =============================================
        // CLEAR UI
        // =============================================

        studentsBox.innerHTML =
            "";


        updateCount();


        empty.style.display =
            "block";


        // =============================================
        // SERVER
        // =============================================

        socket.emit(
            "end-class"
        );

        if (typeof teacherClassJoined !== "undefined") teacherClassJoined = false;

    }
);


// =====================================================
// PAGE CLOSE
// =====================================================

window.addEventListener(
    "beforeunload",
    event => {

        // =============================================
        // CẢNH BÁO GV REFRESH / ĐÓNG TAB NHẦM
        // Chỉ cảnh báo khi GV đang ở trong lớp.
        // Trình duyệt sẽ hiển thị hộp thoại xác nhận
        // chuẩn của Chrome/Safari/Edge.
        // =============================================

        if (
            typeof teacherClassJoined !== "undefined" &&
            teacherClassJoined
        ) {

            event.preventDefault();

            event.returnValue =
                "";

        }


        // =============================================
        // CLEAR RETRY
        // =============================================

        studentRetryTimers.forEach(
            timer => {

                clearTimeout(
                    timer
                );

            }
        );


        // =============================================
        // CLEAR CONNECTION TIMEOUT
        // =============================================

        studentConnectTimeouts.forEach(
            timer => {

                clearTimeout(
                    timer
                );

            }
        );


        // =============================================
        // CLOSE STUDENT PEERS
        // =============================================

        studentPeers.forEach(
            peer => {

                try {

                    peer.screenWatch?.stop();
                    if (peer.connectTimer) clearTimeout(peer.connectTimer);
                    if (peer.retryTimer) clearTimeout(peer.retryTimer);
                    peer.close();

                } catch (_) {}

            }
        );


        // =============================================
        // CLOSE TEACHER PEERS
        // =============================================

        teacherPeers.forEach(
            peer => {

                try {

                    peer.screenWatch?.stop();
                    if (peer.connectTimer) clearTimeout(peer.connectTimer);
                    if (peer.retryTimer) clearTimeout(peer.retryTimer);
                    peer.close();

                } catch (_) {}

            }
        );

    }
);
// Đóng chế độ phóng to màn hình học sinh bằng phím Esc.
document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;

    const expandedCards = document.querySelectorAll("#students .student.expanded");
    if (!expandedCards.length) return;

    expandedCards.forEach(card => {
        card.classList.remove("expanded");
        const studentId = card.id.replace(/^student-/, "");
        if (studentId) {
            socket.emit("student-quality", {
                target: studentId,
                mode: "grid"
            });
            if (studentPeers.get(studentId)?.screenHasFrame) setStudentStatus(studentId, "🟢 Đang xem", true);
        }
    });
    event.preventDefault();
});

