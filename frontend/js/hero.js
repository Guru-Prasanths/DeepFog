/**
 * DEEPFOG — Hero Page Interactive Controller
 * Powers the interactive radar canvas, starry constellation, tactile audio feedback,
 * simple sensors guide, voice assistant, text scale, theme toggle, and modals.
 */

(() => {
    'use strict';

    // ============================================================
    // 0. ACCESSIBILITY: TEXT SCALE & THEME PERSISTENCE
    // ============================================================
    const SCALES = [
        { key: 'normal', label: 'Normal', cls: '' },
        { key: 'large', label: 'Large', cls: 'text-scale-large' },
        { key: 'xl', label: 'XL', cls: 'text-scale-xl' }
    ];
    let scaleIndex = Math.max(0, SCALES.findIndex(s => s.key === (localStorage.getItem('deepfog_text_scale') || 'large')));

    function applyTextScale() {
        document.documentElement.classList.remove('text-scale-large', 'text-scale-xl');
        const current = SCALES[scaleIndex] || SCALES[1];
        if (current.cls) document.documentElement.classList.add(current.cls);
        localStorage.setItem('deepfog_text_scale', current.key);
        const lbl = document.getElementById('heroTextSizeLabel');
        if (lbl) lbl.textContent = current.label;
        return current.label;
    }
    applyTextScale();

    const heroTextSizeBtn = document.getElementById('heroTextSizeBtn');
    if (heroTextSizeBtn) {
        heroTextSizeBtn.addEventListener('click', () => {
            scaleIndex = (scaleIndex + 1) % SCALES.length;
            applyTextScale();
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
        });
    }

    function applyTheme(theme) {
        const isDaylight = theme === 'daylight';
        document.body.classList.toggle('daylight-theme', isDaylight);
        localStorage.setItem('deepfog_theme', isDaylight ? 'daylight' : 'dark');
    }
    applyTheme(localStorage.getItem('deepfog_theme') || 'dark');

    // ============================================================
    // 1. RADAR & CONSTELLATION CANVAS
    // ============================================================
    const canvas = document.getElementById('heroRadarCanvas');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        let width = 0;
        let height = 0;
        let sweepAngle = 0;
        const particles = [];
        const NUM_PARTICLES = 42;

        function resizeCanvas() {
            width = canvas.width = window.innerWidth;
            height = canvas.height = window.innerHeight;
        }
        window.addEventListener('resize', resizeCanvas);
        resizeCanvas();

        for (let i = 0; i < NUM_PARTICLES; i++) {
            particles.push({
                x: Math.random() * width,
                y: Math.random() * height,
                radius: Math.random() * 1.5 + 0.5,
                vx: (Math.random() - 0.5) * 0.25,
                vy: (Math.random() - 0.5) * 0.25,
                alpha: Math.random() * 0.7 + 0.2,
                gold: Math.random() > 0.4
            });
        }

        function drawRadarBackground() {
            ctx.clearRect(0, 0, width, height);

            const cx = width / 2;
            const cy = height * 0.42;
            const maxRadius = Math.min(width, height) * 0.48;

            for (let i = 0; i < particles.length; i++) {
                const p = particles[i];
                p.x += p.vx;
                p.y += p.vy;
                if (p.x < 0) p.x = width;
                if (p.x > width) p.x = 0;
                if (p.y < 0) p.y = height;
                if (p.y > height) p.y = 0;

                ctx.beginPath();
                ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
                ctx.fillStyle = p.gold
                    ? `rgba(245, 158, 11, ${p.alpha * 0.6})`
                    : `rgba(255, 255, 255, ${p.alpha * 0.4})`;
                ctx.fill();

                for (let j = i + 1; j < particles.length; j++) {
                    const p2 = particles[j];
                    const dist = Math.hypot(p.x - p2.x, p.y - p2.y);
                    if (dist < 110) {
                        ctx.beginPath();
                        ctx.moveTo(p.x, p.y);
                        ctx.lineTo(p2.x, p2.y);
                        ctx.strokeStyle = `rgba(245, 158, 11, ${0.12 * (1 - dist / 110)})`;
                        ctx.lineWidth = 0.5;
                        ctx.stroke();
                    }
                }
            }

            [0.2, 0.4, 0.65, 0.9, 1.0].forEach((ratio, idx, arr) => {
                const r = maxRadius * ratio;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.strokeStyle = idx === arr.length - 1
                    ? 'rgba(245, 158, 11, 0.18)'
                    : 'rgba(245, 158, 11, 0.08)';
                ctx.lineWidth = idx === arr.length - 1 ? 1.2 : 0.8;
                ctx.stroke();
            });

            ctx.beginPath();
            ctx.moveTo(cx - maxRadius, cy);
            ctx.lineTo(cx + maxRadius, cy);
            ctx.moveTo(cx, cy - maxRadius);
            ctx.lineTo(cx, cy + maxRadius);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.07)';
            ctx.lineWidth = 1;
            ctx.stroke();

            sweepAngle += 0.012;
            if (sweepAngle > Math.PI * 2) sweepAngle -= Math.PI * 2;

            const sweepX = cx + Math.cos(sweepAngle) * maxRadius;
            const sweepY = cy + Math.sin(sweepAngle) * maxRadius;

            for (let i = 0; i < 16; i++) {
                const a1 = sweepAngle - (i / 16) * 0.45;
                const a2 = sweepAngle - ((i + 1) / 16) * 0.45;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.arc(cx, cy, maxRadius, a2, a1);
                ctx.closePath();
                ctx.fillStyle = `rgba(245, 158, 11, ${(1 - i / 16) * 0.07})`;
                ctx.fill();
            }

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(sweepX, sweepY);
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, 3, 0, Math.PI * 2);
            ctx.fillStyle = '#fbbf24';
            ctx.fill();

            requestAnimationFrame(drawRadarBackground);
        }
        requestAnimationFrame(drawRadarBackground);
    }

    // ============================================================
    // 2. HEADER ACTIONS & TACTILE AUDIO TOGGLE
    // ============================================================
    const soundBtn = document.getElementById('soundToggleBtn');
    if (soundBtn) {
        soundBtn.addEventListener('click', () => {
            if (window.DeepFogAudio) {
                const active = window.DeepFogAudio.toggleMute();
                soundBtn.classList.toggle('muted', !active);
            }
        });
    }

    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) {
        themeBtn.addEventListener('click', () => {
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
            const isNowDay = !document.body.classList.contains('daylight-theme');
            applyTheme(isNowDay ? 'daylight' : 'dark');
        });
    }

    // ============================================================
    // 3. MOUNT SIMPLE SENSORS & COMPONENTS GUIDE ON PAGE
    // ============================================================
    const heroCompMount = document.getElementById('heroComponentsMount');
    if (heroCompMount && window.DeepFogComponents) {
        heroCompMount.innerHTML = window.DeepFogComponents.renderGridHTML();
    }

    // ============================================================
    // 4. VOICE ASSISTANT ON HERO PAGE
    // ============================================================
    const heroVoiceMount = document.getElementById('heroVoiceMount');
    const heroVoiceToggleBtn = document.getElementById('heroVoiceToggleBtn');
    if (heroVoiceMount && window.DeepFogVoice) {
        window.DeepFogVoice.mountWidget(
            heroVoiceMount,
            {
                goDashboard: () => { window.location.href = 'dashboard.html'; },
                openComponentsGuide: () => {
                    const sec = document.getElementById('sensorsGuideSection');
                    if (sec) sec.scrollIntoView({ behavior: 'smooth' });
                },
                stepTextSize: (dir) => {
                    scaleIndex = Math.max(0, Math.min(SCALES.length - 1, scaleIndex + dir));
                    return applyTextScale();
                },
                setTheme: (mode) => applyTheme(mode)
            },
            [
                { label: '🛰 Open 3D Control Room', cmd: 'open dashboard' },
                { label: '🔧 Explain Sensors', cmd: 'explain sensors' },
                { label: 'Aa Bigger Text', cmd: 'bigger text' },
                { label: '☀ Daylight Theme', cmd: 'daylight' },
                { label: '❓ Help', cmd: 'help' }
            ]
        );
        heroVoiceMount.style.display = 'none';

        if (heroVoiceToggleBtn) {
            heroVoiceToggleBtn.addEventListener('click', () => {
                const showing = heroVoiceMount.style.display !== 'none';
                heroVoiceMount.style.display = showing ? 'none' : 'block';
                if (!showing) {
                    if (window.DeepFogAudio) window.DeepFogAudio.select();
                    window.DeepFogVoice.speak('Voice assistant ready. Say "Open dashboard", "Explain sensors", or "Bigger text".', { force: true });
                }
            });
        }
    }

    // ============================================================
    // 5. SIMPLE TECHNICAL MODAL DIALOGS
    // ============================================================
    const modal = document.getElementById('systemModal');
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');
    const modalCloseBtn = document.getElementById('modalCloseBtn');
    const modalDismissBtn = document.getElementById('modalDismissBtn');
    const modalSpeakBtn = document.getElementById('modalSpeakBtn');

    const modalContent = {
        problem: {
            title: '⚠️ Why Mines Need DEEPFOG',
            html: `
                <p>Open-pit mine trucks are huge—often weighing over 240 tons—and operate in thick fog, heavy dust clouds, and steep winding roads.</p>
                <h4>Main Dangers Solved:</h4>
                <ul>
                    <li><strong>25m+ Driver Blind Spots:</strong> Drivers cannot see small cars, rock spills, or cliff edges directly in front of huge haul trucks.</li>
                    <li><strong>Sudden Fog &amp; Dust:</strong> Morning fog and blasting dust drop visibility below 15 meters in seconds.</li>
                    <li><strong>Long Stopping Distance:</strong> Heavy trucks need 40+ meters to brake on steep downhill ramps.</li>
                    <li><strong>Weak Pit Wi-Fi:</strong> Deep pits lose internet signal, so warnings must trigger right inside the cab first.</li>
                </ul>
            `
        },
        pipeline: {
            title: '⚡ How DEEPFOG Works (3 Simple Steps)',
            html: `
                <ol>
                    <li><strong>Step 1 — Sense (Inside the Truck):</strong> Seven compact sensors read light/fog, smoke/gas, obstacle distance, slope tilt, road shaking, and GPS location 5 times every second.</li>
                    <li><strong>Step 2 — Think &amp; Combine (ESP32 Fusion):</strong> Instead of trusting one sensor alone, the ESP32 checks them together (for example, low light + high humidity = real fog) and computes a 0–100 Risk Score.</li>
                    <li><strong>Step 3 — Warn Immediately:</strong> If danger is high, the cab OLED screen + 85dB buzzer alarm sound immediately, nearby trucks get a radio alert, and the 3D satellite dashboard notifies dispatchers by voice.</li>
                </ol>
            `
        },
        architecture: {
            title: '🧠 Dual-ESP32 Hardware Design',
            html: `
                <p>DEEPFOG splits safety sensing and wireless radio work across two fast ESP32 chips so warnings never lag:</p>
                <ul>
                    <li><strong>ESP32-A (Safety Brain):</strong> Reads light, gas, ultrasonic/radar, temperature, humidity, vibration, and tilt sensors every 10–200ms and fires the cab alarm instantly.</li>
                    <li><strong>ESP32-B (Radio &amp; Black Box):</strong> Shares truck warnings over V2V wireless radio, sends live GPS/sensor updates to the control room, and saves safety logs to a MicroSD card.</li>
                </ul>
            `
        },
        risk: {
            title: '🎯 Dynamic Safe-Speed & Risk Engine',
            html: `
                <p>DEEPFOG turns sensor readings into an easy <strong>Safe Speed Recommendation</strong> and a clear 0–100 Risk Score:</p>
                <ul>
                    <li><strong style="color:#10b981;">LOW RISK (0–39):</strong> Road clear, good visibility, steady slope. Safe to cruise normally.</li>
                    <li><strong style="color:#f59e0b;">MEDIUM RISK (40–69):</strong> Moderate fog, dust, or rough road. Advisory recommends slowing down.</li>
                    <li><strong style="color:#ef4444;">HIGH RISK (70–100):</strong> Dense fog + close obstacle, steep tilt, or toxic fumes. Immediate buzzer + voice alert to slow down!</li>
                </ul>
            `
        },
        v2v: {
            title: '📡 Truck-to-Truck (V2V) Wireless Warning',
            html: `
                <p>Trucks talk directly to each other over short-range radio without needing cell towers or internet:</p>
                <ul>
                    <li>Every truck broadcasts its GPS spot, speed, and road hazards 14 times per second.</li>
                    <li>If truck DF-02 hits thick fog or a rock spill on a blind curve, trailing truck DF-01 automatically gets a slowdown alert 300 meters early.</li>
                </ul>
            `
        }
    };

    function openModal(key) {
        const item = modalContent[key];
        if (!item || !modal) return;
        if (window.DeepFogAudio) window.DeepFogAudio.select();
        modalTitle.innerHTML = item.title;
        modalBody.innerHTML = item.html;
        modal.classList.add('open');
        modal.setAttribute('aria-hidden', 'false');
    }

    function closeModal() {
        if (!modal) return;
        if (window.DeepFogAudio) window.DeepFogAudio.touch();
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
    }

    if (modalSpeakBtn) {
        modalSpeakBtn.addEventListener('click', () => {
            if (window.DeepFogVoice && modalBody) {
                window.DeepFogVoice.speak(modalBody.innerText.replace(/\s+/g, ' ').trim(), { force: true });
            }
        });
    }

    document.querySelectorAll('[data-modal]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            openModal(btn.getAttribute('data-modal'));
        });
    });

    if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeModal);
    if (modalDismissBtn) modalDismissBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal && modal.classList.contains('open')) {
            closeModal();
        }
    });
})();
