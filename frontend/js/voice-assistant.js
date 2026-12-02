/**
 * DEEPFOG — Voice Assistant & Spoken Sensor Alert Notifier
 * Uses browser Web Speech API (SpeechRecognition + SpeechSynthesis)
 * with 1-tap quick voice command chips and manual text command fallback.
 *
 * Exposes window.DeepFogVoice
 */
window.DeepFogVoice = (() => {
    'use strict';

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
    const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window;

    let recognition = null;
    let isListening = false;
    let continuousMode = localStorage.getItem('deepfog_voice_continuous') === 'true';
    let alertsSpokenEnabled = localStorage.getItem('deepfog_voice_alerts') !== 'false';
    let isSpeaking = false;
    let handlers = {};
    let uiElements = {};

    // Alert deduplication / cooldown tracker (key -> timestamp ms)
    const alertCooldowns = {};
    const ALERT_COOLDOWN_MS = 18000;
    let lastSpokenMessage = '';

    // ============================================================
    // TEXT-TO-SPEECH (ALERT NOTIFICATIONS & REPLIES)
    // ============================================================
    function speak(text, options = {}) {
        if (!text) return;
        const { priority = 'normal', force = false } = options;
        lastSpokenMessage = text;

        updateBubble(text, priority === 'high' ? 'alert' : 'reply');

        if (!hasTTS) return;
        if (!force && !alertsSpokenEnabled && priority === 'alert') return;
        if (window.DeepFogAudio && !window.DeepFogAudio.isEnabled() && !force) return;

        try {
            if (priority === 'high' || force) {
                window.speechSynthesis.cancel();
            }

            const utter = new SpeechSynthesisUtterance(text);
            utter.rate = priority === 'high' ? 1.06 : 1.0;
            utter.pitch = priority === 'high' ? 1.05 : 1.0;
            utter.volume = 1.0;

            const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
            const preferred = voices.find(v => v.lang && v.lang.startsWith('en') && /natural|google|samantha|aria|jenny|daniel/i.test(v.name))
                || voices.find(v => v.lang && v.lang.startsWith('en'));
            if (preferred) utter.voice = preferred;

            utter.onstart = () => {
                isSpeaking = true;
                setStatus(isListening ? 'Speaking (Mic Paused)' : 'Speaking...');
                // Pause recognition briefly to avoid picking up our own TTS
                if (recognition && isListening) {
                    try { recognition.abort(); } catch (e) {}
                }
            };

            utter.onend = () => {
                isSpeaking = false;
                setStatus(isListening ? 'Listening...' : 'Ready');
                if (continuousMode && isListening) {
                    setTimeout(() => startRecognitionInternal(), 280);
                }
            };

            utter.onerror = () => {
                isSpeaking = false;
                setStatus('Ready');
            };

            window.speechSynthesis.speak(utter);
        } catch (err) {
            isSpeaking = false;
        }
    }

    function stopSpeaking() {
        if (hasTTS) {
            try { window.speechSynthesis.cancel(); } catch (e) {}
        }
        isSpeaking = false;
    }

    /**
     * Trigger spoken + visual notification for a sensor alert
     */
    function notifySensorAlert(alertObj) {
        if (!alertObj || !alertObj.key) return;
        const now = Date.now();
        const last = alertCooldowns[alertObj.key] || 0;
        const cooldown = alertObj.cooldownMs || ALERT_COOLDOWN_MS;
        if (now - last < cooldown) return;

        alertCooldowns[alertObj.key] = now;

        if (alertsSpokenEnabled) {
            if (window.DeepFogAudio && alertObj.severity === 'HIGH') {
                window.DeepFogAudio.warning();
            }
            speak(alertObj.spokenText, {
                priority: alertObj.severity === 'HIGH' ? 'high' : 'alert',
                force: false
            });
        } else {
            updateBubble(alertObj.spokenText, 'alert');
        }
    }

    // ============================================================
    // SPEECH RECOGNITION (VOICE COMMANDS)
    // ============================================================
    function ensureRecognition() {
        if (!SpeechRec) return null;
        if (recognition) return recognition;

        recognition = new SpeechRec();
        recognition.lang = 'en-US';
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.continuous = false;

        recognition.onstart = () => {
            setStatus('Listening... Speak a command');
            updateMicBtn(true);
        };

        recognition.onresult = (event) => {
            let interim = '';
            let finalText = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const tr = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    finalText += tr;
                } else {
                    interim += tr;
                }
            }
            if (interim && uiElements.transcriptEl) {
                uiElements.transcriptEl.textContent = `"${interim}..."`;
            }
            if (finalText.trim()) {
                handleCommand(finalText.trim());
            }
        };

        recognition.onerror = (event) => {
            if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
                isListening = false;
                updateMicBtn(false);
                setStatus('Mic blocked — type or tap a quick command');
                updateBubble('Microphone permission is blocked. You can still type commands or tap any quick button below.', 'info');
            } else if (event.error === 'no-speech') {
                if (!continuousMode || !isListening) {
                    isListening = false;
                    updateMicBtn(false);
                    setStatus('No speech heard — tap Mic to try again');
                }
            } else if (event.error !== 'aborted') {
                isListening = false;
                updateMicBtn(false);
                setStatus('Voice ready — tap Mic or type command');
            }
        };

        recognition.onend = () => {
            if (isListening && continuousMode && !isSpeaking) {
                setTimeout(() => startRecognitionInternal(), 220);
            } else if (!isSpeaking) {
                isListening = false;
                updateMicBtn(false);
                setStatus('Ready');
            }
        };

        return recognition;
    }

    function startRecognitionInternal() {
        const rec = ensureRecognition();
        if (!rec) return false;
        try {
            rec.start();
            return true;
        } catch (e) {
            return false;
        }
    }

    function toggleListening() {
        if (!SpeechRec) {
            const msg = 'Browser voice mic is unavailable here. Use the quick command buttons or type a command.';
            setStatus('Use quick commands or text box');
            speak(msg, { force: true });
            if (uiElements.textInput) uiElements.textInput.focus();
            return false;
        }

        if (isListening) {
            isListening = false;
            try { recognition && recognition.stop(); } catch (e) {}
            updateMicBtn(false);
            setStatus('Ready');
            return false;
        }

        stopSpeaking();
        isListening = true;
        updateMicBtn(true);
        if (window.DeepFogAudio) window.DeepFogAudio.select();
        startRecognitionInternal();
        return true;
    }

    function setAlertsEnabled(enabled) {
        alertsSpokenEnabled = !!enabled;
        localStorage.setItem('deepfog_voice_alerts', String(alertsSpokenEnabled));
        updateAlertToggleBtn();
        if (alertsSpokenEnabled) {
            speak('Voice sensor alerts enabled.', { force: true });
        } else {
            stopSpeaking();
            updateBubble('Voice sensor alerts muted. Visual alerts remain active.', 'info');
        }
    }

    function toggleAlertsEnabled() {
        setAlertsEnabled(!alertsSpokenEnabled);
        return alertsSpokenEnabled;
    }

    function setContinuousMode(enabled) {
        continuousMode = !!enabled;
        localStorage.setItem('deepfog_voice_continuous', String(continuousMode));
    }

    // ============================================================
    // NATURAL COMMAND PARSER
    // ============================================================
    function handleCommand(rawText) {
        const text = String(rawText || '').trim();
        if (!text) return;

        if (uiElements.transcriptEl) {
            uiElements.transcriptEl.textContent = `You: "${text}"`;
        }
        const q = text.toLowerCase();

        // 1. Truck Selection
        if (/(truck\s*1|truck\s*one|df\s*-?\s*0?1|alpha|cat\b|first truck)/i.test(q)) {
            if (handlers.selectTruck) {
                const reply = handlers.selectTruck('DF-01');
                speak(reply || 'Selected truck DF-01, CAT 797F.', { force: true });
                return;
            }
        }
        if (/(truck\s*2|truck\s*two|df\s*-?\s*0?2|bravo|komatsu|second truck)/i.test(q)) {
            if (handlers.selectTruck) {
                const reply = handlers.selectTruck('DF-02');
                speak(reply || 'Selected truck DF-02, Komatsu 930E.', { force: true });
                return;
            }
        }
        if (/(truck\s*3|truck\s*three|df\s*-?\s*0?3|charlie|belaz|third truck)/i.test(q)) {
            if (handlers.selectTruck) {
                const reply = handlers.selectTruck('DF-03');
                speak(reply || 'Selected truck DF-03, BelAZ 75710.', { force: true });
                return;
            }
        }

        // 2. Emergency Slowdown / Resume Cruise
        if (/(emergency|slow\s*down|stop\s*fleet|all\s*slow|brake|halt)/i.test(q)) {
            if (handlers.emergencySlow) {
                const reply = handlers.emergencySlow();
                speak(reply || 'All-fleet slowdown active. Fleet speed capped safely.', { priority: 'high', force: true });
                return;
            }
        }
        if (/(resume\s*(auto)?\s*cruise|auto\s*cruise|normal\s*cruise|resume\s*fleet)/i.test(q)) {
            if (handlers.resumeCruise) {
                const reply = handlers.resumeCruise();
                speak(reply || 'Auto cruise resumed for all haul trucks.', { force: true });
                return;
            }
        }

        // 3. 3D / 2D View & Camera Presets
        if (/(3d|three\s*d|satellite|mining\s*area|mine\s*view)/i.test(q) && !/top/i.test(q)) {
            if (handlers.setMapView) {
                handlers.setMapView('3d');
                speak('Switched to realistic 3D satellite mining view.', { force: true });
                return;
            }
        }
        if (/(2d|two\s*d|radar\s*view|tactical\s*radar)/i.test(q)) {
            if (handlers.setMapView) {
                handlers.setMapView('2d');
                speak('Switched to 2D tactical radar view.', { force: true });
                return;
            }
        }
        if (/(follow|chase)/i.test(q)) {
            if (handlers.setCameraMode) {
                handlers.setCameraMode('follow');
                speak('Following selected 3D haul truck.', { force: true });
                return;
            }
        }
        if (/(top\s*view|overhead|bird|satellite\s*top)/i.test(q)) {
            if (handlers.setCameraMode) {
                handlers.setCameraMode('top');
                speak('Switched to top-down satellite view.', { force: true });
                return;
            }
        }
        if (/(cab\s*view|driver\s*view|inside|first\s*person)/i.test(q)) {
            if (handlers.setCameraMode) {
                handlers.setCameraMode('cab');
                speak('Switched to 3D driver cab view.', { force: true });
                return;
            }
        }
        if (/(orbit|overview|reset\s*(cam|camera|view)|pit\s*view)/i.test(q)) {
            if (handlers.setCameraMode) {
                handlers.setCameraMode('orbit');
                speak('Reset to 3D pit orbit view.', { force: true });
                return;
            }
        }
        if (/zoom\s*in|closer/i.test(q) && handlers.zoom3D) {
            handlers.zoom3D('in');
            speak('Zooming in.', { force: true });
            return;
        }
        if (/zoom\s*out|farther|back\s*up/i.test(q) && handlers.zoom3D) {
            handlers.zoom3D('out');
            speak('Zooming out.', { force: true });
            return;
        }

        // 4. Fog & Rock Spill & Simulation Controls
        if (/(fog\s*off|clear\s*fog|remove\s*fog|disable\s*fog)/i.test(q) && handlers.setFog) {
            handlers.setFog(false);
            speak('Fog zone cleared. Pit visibility restored.', { force: true });
            return;
        }
        if (/(fog\s*on|show\s*fog|enable\s*fog|add\s*fog)/i.test(q) && handlers.setFog) {
            handlers.setFog(true);
            speak('Dense fog zone enabled on Sector 2 switchback.', { force: true });
            return;
        }
        if (/fog/i.test(q) && handlers.toggleFog) {
            const on = handlers.toggleFog();
            speak(on ? 'Fog zone enabled.' : 'Fog zone cleared.', { force: true });
            return;
        }
        if (/(clear\s*rock|remove\s*rock)/i.test(q) && handlers.setRockSpill) {
            handlers.setRockSpill(false);
            speak('Rock spill hazard cleared from haul road.', { force: true });
            return;
        }
        if (/(rock\s*spill|rock|boulder|obstacle)/i.test(q) && handlers.toggleRockSpill) {
            const on = handlers.toggleRockSpill();
            speak(on ? 'Warning! Rock spill placed on haul road.' : 'Rock spill cleared.', { force: true });
            return;
        }
        if (/(pause)/i.test(q) && handlers.setPaused) {
            handlers.setPaused(true);
            speak('Simulation paused.', { force: true });
            return;
        }
        if (/(play|start\s*sim|resume\s*sim|unpause)/i.test(q) && handlers.setPaused) {
            handlers.setPaused(false);
            speak('Simulation running.', { force: true });
            return;
        }

        // 5. Text Size & Theme Controls
        if (/(bigger\s*text|large\s*text|larger|increase\s*text|big\s*font)/i.test(q) && handlers.stepTextSize) {
            const label = handlers.stepTextSize(1);
            speak(`Text size set to ${label}.`, { force: true });
            return;
        }
        if (/(smaller\s*text|normal\s*text|default\s*text|reset\s*text)/i.test(q) && handlers.stepTextSize) {
            const label = handlers.stepTextSize(-1);
            speak(`Text size set to ${label}.`, { force: true });
            return;
        }
        if (/(daylight|light\s*theme|bright\s*theme|light\s*mode)/i.test(q) && handlers.setTheme) {
            handlers.setTheme('daylight');
            speak('Switched to high-visibility daylight display.', { force: true });
            return;
        }
        if (/(dark\s*theme|dark\s*mode|night\s*theme)/i.test(q) && handlers.setTheme) {
            handlers.setTheme('dark');
            speak('Switched to dark control room display.', { force: true });
            return;
        }

        // 6. Sensor & Component Explanations
        if (/(explain|component|parts|hardware|what\s*sensors|sensor\s*guide|how\s*it\s*works)/i.test(q) && handlers.openComponentsGuide) {
            handlers.openComponentsGuide();
            speak('Opening the simple sensors and components guide. DEEPFOG uses an ESP32 brain with light, gas, climate, ultrasonic distance, tilt, vibration, and GPS sensors.', { force: true });
            return;
        }

        // 7. Read Live Status / Sensors / Alerts
        if (/(alert|warning|danger|problem)/i.test(q) && handlers.getAlertSummary) {
            speak(handlers.getAlertSummary(), { force: true });
            return;
        }
        if (/(sensor|reading|weather|temp|humidity|gas|visibility|speed|distance|tilt|check)/i.test(q) && handlers.getSensorSummary) {
            speak(handlers.getSensorSummary(), { force: true });
            return;
        }
        if (/(status|report|fleet|summary)/i.test(q) && handlers.getFleetSummary) {
            speak(handlers.getFleetSummary(), { force: true });
            return;
        }

        // 8. Navigation
        if (/(dashboard|control\s*room|launch|open\s*map)/i.test(q) && handlers.goDashboard) {
            speak('Opening Tactical Control Room.', { force: true });
            setTimeout(() => handlers.goDashboard(), 650);
            return;
        }
        if (/(home|landing|main\s*page)/i.test(q) && handlers.goHome) {
            speak('Returning to DEEPFOG home page.', { force: true });
            setTimeout(() => handlers.goHome(), 550);
            return;
        }

        // 9. Mute / Unmute Voice Alerts
        if (/(mute\s*voice|mute\s*alert|stop\s*talking|be\s*quiet|silence)/i.test(q)) {
            setAlertsEnabled(false);
            return;
        }
        if (/(unmute\s*voice|voice\s*on|alerts\s*on)/i.test(q)) {
            setAlertsEnabled(true);
            return;
        }

        // 10. Help
        if (/(help|command|what\s*can\s*you)/i.test(q)) {
            speak('Try saying: Select truck 2, Show 3D view, Follow truck, Read sensors, Toggle fog, Rock spill, Emergency slow down, Bigger text, or Explain sensors.', { force: true });
            return;
        }

        speak(`I heard "${text}". Try commands like "Read sensors", "Select truck 2", "Show 3D", "Toggle fog", "Slow down", or "Explain sensors".`, { force: true });
    }

    // ============================================================
    // UI BINDING & WIDGET MOUNTING
    // ============================================================
    function setStatus(txt) {
        if (uiElements.statusEl) uiElements.statusEl.textContent = txt;
    }

    function updateBubble(txt, kind = 'reply') {
        if (!uiElements.replyEl) return;
        uiElements.replyEl.textContent = txt;
        uiElements.replyEl.className = `va-reply-bubble va-${kind}`;
    }

    function updateMicBtn(active) {
        if (!uiElements.micBtn) return;
        uiElements.micBtn.classList.toggle('listening', !!active);
        const lbl = uiElements.micBtn.querySelector('.va-mic-label');
        if (lbl) lbl.textContent = active ? 'Listening... (Tap to Stop)' : 'Tap to Speak';
    }

    function updateAlertToggleBtn() {
        if (!uiElements.alertToggleBtn) return;
        uiElements.alertToggleBtn.classList.toggle('active', alertsSpokenEnabled);
        uiElements.alertToggleBtn.innerHTML = alertsSpokenEnabled
            ? '<span>🔊</span><span>Voice Alerts: ON</span>'
            : '<span>🔇</span><span>Voice Alerts: OFF</span>';
    }

    function mountWidget(containerEl, customHandlers = {}, quickCommands = []) {
        handlers = { ...handlers, ...customHandlers };
        if (!containerEl) return;

        const chips = quickCommands.length ? quickCommands : [
            { label: '📊 Fleet Status', cmd: 'fleet status' },
            { label: '📡 Read Sensors', cmd: 'read sensors' },
            { label: '⚠️ Active Alerts', cmd: 'any alerts' },
            { label: '🛰 3D Follow Truck', cmd: 'follow truck' },
            { label: '🛑 Slow Fleet', cmd: 'slow down' },
            { label: '🔧 Explain Sensors', cmd: 'explain sensors' }
        ];

        containerEl.innerHTML = `
            <div class="voice-assistant-card" role="region" aria-label="Voice Assistant Control">
                <div class="va-top-row">
                    <div class="va-title-group">
                        <span class="va-ai-dot"></span>
                        <strong class="va-title">DEEPFOG Voice Assistant</strong>
                        <span class="va-status-badge" id="vaStatusText">Ready</span>
                    </div>
                    <div class="va-controls-right">
                        <button type="button" class="va-btn va-btn-alerts" id="vaAlertToggleBtn" title="Toggle spoken sensor alert warnings"></button>
                        <button type="button" class="va-btn va-btn-mic" id="vaMicBtn" title="Speak a voice command">
                            <span class="va-mic-icon">🎙</span>
                            <span class="va-mic-label">Tap to Speak</span>
                        </button>
                    </div>
                </div>
                <div class="va-feedback-row">
                    <div class="va-transcript" id="vaTranscript">${SpeechRec ? 'Say a command (e.g. "Read sensors", "Show 3D", "Slow down")' : 'Tap a quick command or type below (Voice mic not supported in this browser)'}</div>
                    <div class="va-reply-bubble" id="vaReplyBubble">Voice alerts are ready. I will announce sensor dangers and follow your voice commands.</div>
                </div>
                <div class="va-bottom-row">
                    <div class="va-quick-chips">
                        ${chips.map(c => `<button type="button" class="va-chip" data-va-cmd="${c.cmd}">${c.label}</button>`).join('')}
                    </div>
                    <form class="va-text-form" id="vaTextForm">
                        <input type="text" id="vaTextInput" class="va-text-input" placeholder="Type a command (e.g. select truck 1, toggle fog)..." aria-label="Type voice command">
                        <button type="submit" class="va-btn va-btn-send">Run</button>
                    </form>
                </div>
            </div>
        `;

        uiElements = {
            micBtn: containerEl.querySelector('#vaMicBtn'),
            alertToggleBtn: containerEl.querySelector('#vaAlertToggleBtn'),
            statusEl: containerEl.querySelector('#vaStatusText'),
            transcriptEl: containerEl.querySelector('#vaTranscript'),
            replyEl: containerEl.querySelector('#vaReplyBubble'),
            textInput: containerEl.querySelector('#vaTextInput'),
            textForm: containerEl.querySelector('#vaTextForm')
        };

        updateAlertToggleBtn();

        if (uiElements.micBtn) {
            uiElements.micBtn.addEventListener('click', toggleListening);
        }
        if (uiElements.alertToggleBtn) {
            uiElements.alertToggleBtn.addEventListener('click', toggleAlertsEnabled);
        }
        if (uiElements.textForm) {
            uiElements.textForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const val = uiElements.textInput.value.trim();
                if (!val) return;
                uiElements.textInput.value = '';
                handleCommand(val);
            });
        }
        containerEl.querySelectorAll('[data-va-cmd]').forEach((btn) => {
            btn.addEventListener('click', () => {
                handleCommand(btn.getAttribute('data-va-cmd'));
            });
        });
    }

    function registerHandlers(newHandlers) {
        handlers = { ...handlers, ...newHandlers };
    }

    return {
        mountWidget,
        registerHandlers,
        speak,
        stopSpeaking,
        notifySensorAlert,
        handleCommand,
        toggleListening,
        toggleAlertsEnabled,
        setAlertsEnabled,
        setContinuousMode,
        isAlertsEnabled: () => alertsSpokenEnabled,
        getLastSpoken: () => lastSpokenMessage
    };
})();
