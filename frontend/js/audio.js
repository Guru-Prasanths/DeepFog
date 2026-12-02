/**
 * DEEPFOG — Industrial Tactile Audio & Haptic Engine
 * 100% Offline Web Audio API Synthesizer
 * Provides crisp capacitive touch sounds, mechanical clicks, sonar pings, and alert tones.
 * Zero external audio files required. Zero latency. Fully offline.
 */

const DeepFogAudio = (() => {
    'use strict';

    let ctx = null;
    let enabled = true;
    let lastHoverTime = 0;

    /**
     * Lazy initialize Web Audio Context on first user touch / click
     */
    function initContext() {
        if (!ctx) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (AudioContextClass) {
                ctx = new AudioContextClass();
            }
        }
        if (ctx && ctx.state === 'suspended') {
            ctx.resume();
        }
    }

    // Ensure audio context wakes on any initial pointer/touch event
    ['click', 'touchstart', 'pointerdown', 'keydown'].forEach(evt => {
        window.addEventListener(evt, () => initContext(), { once: true, passive: true });
    });

    /**
     * Tactile Haptic Vibration for touchscreens
     */
    function haptic(ms = 15) {
        if (navigator.vibrate) {
            try {
                navigator.vibrate(ms);
            } catch (e) {}
        }
    }

    /**
     * Touch Click Sound: Crisp capacitive micro-chirp
     */
    function touch() {
        if (!enabled) return;
        initContext();
        if (!ctx) return;
        haptic(15);

        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            // Fast pitch drop for a crisp glass-like touch feedback
            osc.type = 'sine';
            osc.frequency.setValueAtTime(1600, now);
            osc.frequency.exponentialRampToValueAtTime(320, now + 0.035);

            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + 0.035);
        } catch (e) {}
    }

    /**
     * Micro Hover Tick: Ultra subtle tick on hover / focus
     */
    function hover() {
        if (!enabled) return;
        const nowMs = Date.now();
        if (nowMs - lastHoverTime < 60) return; // Debounce rapid hover
        lastHoverTime = nowMs;

        initContext();
        if (!ctx) return;

        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'triangle';
            osc.frequency.setValueAtTime(2800, now);

            gain.gain.setValueAtTime(0.02, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + 0.015);
        } catch (e) {}
    }

    /**
     * Select / Card Click: Solid relay latch sound
     */
    function select() {
        if (!enabled) return;
        initContext();
        if (!ctx) return;
        haptic(22);

        try {
            const now = ctx.currentTime;
            
            // Primary ping
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.type = 'sine';
            osc1.frequency.setValueAtTime(950, now);
            osc1.frequency.exponentialRampToValueAtTime(1400, now + 0.06);

            gain1.gain.setValueAtTime(0.06, now);
            gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.start(now);
            osc1.stop(now + 0.06);

            // Sub-click
            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(320, now);
            gain2.gain.setValueAtTime(0.05, now);
            gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            osc2.start(now);
            osc2.stop(now + 0.04);
        } catch (e) {}
    }

    /**
     * Warning / Emergency Alert Tone
     */
    function warning() {
        if (!enabled) return;
        initContext();
        if (!ctx) return;
        haptic([40, 60, 40]);

        try {
            const now = ctx.currentTime;
            [0, 0.12].forEach((offset, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(idx === 0 ? 620 : 440, now + offset);

                gain.gain.setValueAtTime(0.09, now + offset);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.09);

                osc.connect(gain);
                gain.connect(ctx.destination);

                osc.start(now + offset);
                osc.stop(now + offset + 0.09);
            });
        } catch (e) {}
    }

    /**
     * Affirmative / Cruise Resumed Chime
     */
    function affirmative() {
        if (!enabled) return;
        initContext();
        if (!ctx) return;
        haptic(20);

        try {
            const now = ctx.currentTime;
            const notes = [587.33, 880]; // D5 -> A5
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const start = now + idx * 0.07;
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, start);

                gain.gain.setValueAtTime(0.06, start);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);

                osc.connect(gain);
                gain.connect(ctx.destination);

                osc.start(start);
                osc.stop(start + 0.12);
            });
        } catch (e) {}
    }

    /**
     * Toggle Switch Audio
     */
    function toggle(state) {
        if (!enabled) return;
        initContext();
        if (!ctx) return;
        haptic(12);

        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            const startFreq = state ? 540 : 880;
            const endFreq = state ? 920 : 480;

            osc.frequency.setValueAtTime(startFreq, now);
            osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.04);

            gain.gain.setValueAtTime(0.05, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + 0.04);
        } catch (e) {}
    }

    /**
     * Sonar Radar Ping
     */
    function radarPing(freq = 1250) {
        if (!enabled) return;
        initContext();
        if (!ctx) return;

        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);

            gain.gain.setValueAtTime(0.03, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + 0.14);
        } catch (e) {}
    }

    /**
     * Toggle global sound on/off
     */
    function toggleMute() {
        enabled = !enabled;
        if (enabled) touch();
        return enabled;
    }

    function isEnabled() {
        return enabled;
    }

    /**
     * Attach automatic touch and hover sounds to all interactive elements
     */
    function attachGlobalListeners() {
        const interactiveSelector = 'button, a, .truck-item-card, .ctrl-btn-small, .ttp-tab, select, input[type="checkbox"]';
        
        document.addEventListener('pointerdown', (e) => {
            const target = e.target.closest(interactiveSelector);
            if (target) {
                // If it's a specific button handled elsewhere, standard touch provides haptic and sound
                if (!target.classList.contains('btn-emergency-slow') && !target.classList.contains('btn-resume-cruise')) {
                    touch();
                }
            }
        }, { passive: true });

        document.addEventListener('pointerover', (e) => {
            const target = e.target.closest(interactiveSelector);
            if (target) {
                hover();
            }
        }, { passive: true });
    }

    // Auto-attach when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', attachGlobalListeners);
    } else {
        attachGlobalListeners();
    }

    return {
        touch,
        hover,
        select,
        warning,
        affirmative,
        toggle,
        radarPing,
        haptic,
        toggleMute,
        isEnabled
    };
})();

// Export globally
window.DeepFogAudio = DeepFogAudio;
