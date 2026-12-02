/**
 * DEEPFOG — Tactical 3D Mission Control Dashboard Controller
 * Orchestrates:
 *   - Live multi-truck fleet simulation & optional backend REST/WS sync
 *   - 3D Satellite Mining View (DeepFog3D) & 2D Tactical Radar View
 *   - Voice Assistant commands & spoken sensor alert notifications (DeepFogVoice)
 *   - Plain-English Sensors & Hardware Guide (DeepFogComponents)
 *   - Accessibility controls (Large/XL Text Scale & Dark/Daylight Theme)
 */

(() => {
    'use strict';

    // ============================================================
    // 0. ACCESSIBILITY: TEXT SCALE & THEME
    // ============================================================
    const SCALES = [
        { key: 'normal', label: 'Normal', cls: '' },
        { key: 'large', label: 'Large', cls: 'text-scale-large' },
        { key: 'xl', label: 'XL', cls: 'text-scale-xl' }
    ];
    let scaleIndex = Math.max(0, SCALES.findIndex(s => s.key === (localStorage.getItem('deepfog_text_scale') || 'large')));

    function applyTextScale() {
        document.documentElement.classList.remove('text-scale-large', 'text-scale-xl');
        const cur = SCALES[scaleIndex] || SCALES[1];
        if (cur.cls) document.documentElement.classList.add(cur.cls);
        localStorage.setItem('deepfog_text_scale', cur.key);
        const lbl = document.getElementById('dashTextSizeLabel');
        if (lbl) lbl.textContent = cur.label;
        if (window.DeepFog3D) setTimeout(() => window.DeepFog3D.resize(), 60);
        return cur.label;
    }
    applyTextScale();

    const dashTextSizeBtn = document.getElementById('dashTextSizeBtn');
    if (dashTextSizeBtn) {
        dashTextSizeBtn.addEventListener('click', () => {
            scaleIndex = (scaleIndex + 1) % SCALES.length;
            applyTextScale();
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
        });
    }

    function applyTheme(theme) {
        const isDay = theme === 'daylight';
        document.body.classList.toggle('daylight-theme', isDay);
        localStorage.setItem('deepfog_theme', isDay ? 'daylight' : 'dark');
    }
    applyTheme(localStorage.getItem('deepfog_theme') || 'dark');

    const dashThemeBtn = document.getElementById('dashThemeBtn');
    if (dashThemeBtn) {
        dashThemeBtn.addEventListener('click', () => {
            const nextDay = !document.body.classList.contains('daylight-theme');
            applyTheme(nextDay ? 'daylight' : 'dark');
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
        });
    }

    // ============================================================
    // 1. FLEET STATE & TELEMETRY
    // ============================================================
    const fleet = {
        'DF-01': {
            id: 'DF-01',
            name: 'CAT 797F (240t)',
            risk: 'LOW',
            speed: 34,
            baseSpeed: 34,
            safeSpeed: 38,
            radarDist: 86,
            roadClearance: 2.8,
            location: 'Ramp #2 Uphill',
            statusDot: 'dot-green',
            progress: 0.78,
            dir: 1,
            pitch: '+4.2°',
            roll: '-1.1°',
            shock: '0.08 G',
            lux: 240,
            temp: 23.8,
            humidity: 62.4,
            dust: 120,
            danger: false,
            source: 'SIMULATED'
        },
        'DF-02': {
            id: 'DF-02',
            name: 'Komatsu 930E',
            risk: 'HIGH',
            speed: 44,
            baseSpeed: 44,
            safeSpeed: 22,
            radarDist: 18,
            roadClearance: 1.4,
            location: 'S-Curve Fog Zone',
            statusDot: 'dot-red',
            progress: 0.50,
            dir: -1,
            pitch: '+8.4°',
            roll: '-2.8°',
            shock: '0.12 G',
            lux: 118,
            temp: 24.6,
            humidity: 91.2,
            dust: 440,
            danger: true,
            source: 'SIMULATED'
        },
        'DF-03': {
            id: 'DF-03',
            name: 'BelAZ 75710',
            risk: 'LOW',
            speed: 14,
            baseSpeed: 16,
            safeSpeed: 26,
            radarDist: 45,
            roadClearance: 3.4,
            location: 'Bench #4 Shovel',
            statusDot: 'dot-cyan',
            progress: 0.16,
            dir: 1,
            pitch: '+1.5°',
            roll: '+0.4°',
            shock: '0.05 G',
            lux: 310,
            temp: 24.1,
            humidity: 58.0,
            dust: 155,
            danger: false,
            source: 'SIMULATED'
        }
    };

    let selectedTruckId = localStorage.getItem('deepfog_selected_truck') || 'DF-02';
    let isPaused = false;
    let fogZoneVisible = localStorage.getItem('deepfog_fog_zone') !== 'false';
    let rockSpillActive = false;
    let emergencySlowActive = false;
    let simSpeedMultiplier = 1;
    let activeTab = 'v2v';
    let nightOpsMode = localStorage.getItem('deepfog_night_mode') || 'IR';
    let activeMapView = '3d'; // '3d' | '2d'
    let activeCamMode = 'orbit';

    // ============================================================
    // 2. UTC DIGITAL CLOCK
    // ============================================================
    const utcClockEl = document.getElementById('utcClockTime');
    function getUtcTimeStr() {
        const now = new Date();
        const h = String(now.getUTCHours()).padStart(2, '0');
        const m = String(now.getUTCMinutes()).padStart(2, '0');
        const s = String(now.getUTCSeconds()).padStart(2, '0');
        return `${h}:${m}:${s}`;
    }
    function updateClock() {
        if (utcClockEl) utcClockEl.textContent = getUtcTimeStr();
    }
    updateClock();
    setInterval(updateClock, 1000);

    // ============================================================
    // 3. TRUCK CARDS & RIGHT TELEMETRY RENDERING
    // ============================================================
    function renderFleetCards() {
        Object.values(fleet).forEach((t) => {
            const card = document.getElementById(`card-${t.id}`);
            if (!card) return;

            card.classList.toggle('active-selected', t.id === selectedTruckId);
            card.classList.toggle('danger-alert', t.risk === 'HIGH');

            const dot = card.querySelector('.tic-status-dot');
            if (dot) {
                dot.className = `tic-status-dot ${t.risk === 'HIGH' ? 'dot-red' : t.id === 'DF-03' ? 'dot-cyan' : 'dot-green'}`;
            }

            const badge = card.querySelector('.risk-badge');
            if (badge) {
                badge.textContent = `${t.risk} RISK`;
                badge.className = `risk-badge ${t.risk === 'HIGH' ? 'high' : t.risk === 'MEDIUM' ? 'medium' : 'low'}`;
            }

            const vals = card.querySelectorAll('.tic-metric-val');
            if (vals[0]) {
                vals[0].textContent = `${Math.round(t.speed)} / ${Math.round(t.safeSpeed)} km/h`;
                vals[0].className = `tic-metric-val ${t.speed > t.safeSpeed + 5 ? 'alert-red' : ''}`;
            }
            if (vals[1]) {
                vals[1].textContent = t.radarDist < 25 ? `${Math.round(t.radarDist)} m ⚠️` : `${Math.round(t.radarDist)} m`;
                vals[1].className = `tic-metric-val ${t.radarDist < 25 ? 'alert-red' : ''}`;
            }
            if (vals[2]) {
                vals[2].textContent = `${t.roadClearance.toFixed(1)} m`;
                vals[2].className = `tic-metric-val ${t.roadClearance < 1.8 ? 'alert-red' : ''}`;
            }
            if (vals[3]) {
                vals[3].textContent = t.location;
            }
        });
    }

    function updateSelectedRightPanel() {
        const truck = fleet[selectedTruckId];
        if (!truck) return;

        const selLabel = document.getElementById('selectedCabLabel');
        const selBadge = document.getElementById('selectedRiskBadge');
        if (selLabel) selLabel.textContent = truck.id;
        if (selBadge) {
            selBadge.textContent = truck.risk;
            selBadge.className = `risk-badge ${truck.risk === 'HIGH' ? 'high' : truck.risk === 'MEDIUM' ? 'medium' : 'low'}`;
        }

        const speedVal = document.getElementById('currentSpeedVal');
        const advBanner = document.getElementById('speedAdvisoryBanner');
        const brakeText = document.getElementById('brakingDistText');
        const brakeBar = document.getElementById('brakingProgressBar');

        const spd = Math.round(truck.speed);
        const safe = Math.round(truck.safeSpeed);

        if (speedVal) speedVal.textContent = spd;
        if (advBanner) {
            if (spd > safe) {
                const diff = spd - safe;
                advBanner.textContent = `SAFE LIMIT: ${safe} KM/H (${diff} OVER!)`;
                advBanner.style.borderColor = 'rgba(239, 68, 68, 0.7)';
                advBanner.style.color = '#fca5a5';
                advBanner.style.background = 'rgba(239, 68, 68, 0.2)';
            } else {
                advBanner.textContent = `SAFE LIMIT: ${safe} KM/H (SAFE CRUISE)`;
                advBanner.style.borderColor = 'rgba(16, 185, 129, 0.65)';
                advBanner.style.color = '#6ee7b7';
                advBanner.style.background = 'rgba(16, 185, 129, 0.16)';
            }
        }

        if (brakeText) {
            const stoppingDist = ((spd * spd) / 45).toFixed(1);
            brakeText.textContent = `${stoppingDist}m Stop / ${Math.round(truck.radarDist)}m Clear`;
            brakeText.className = parseFloat(stoppingDist) > truck.radarDist || truck.danger ? 'braking-danger-text' : '';
        }

        if (brakeBar) {
            const pct = Math.min(100, Math.max(12, (spd / 52) * 100));
            brakeBar.style.width = `${pct}%`;
        }

        const pitchEl = document.getElementById('imuPitchVal');
        const rollEl = document.getElementById('imuRollVal');
        const shockEl = document.getElementById('imuShockVal');
        if (pitchEl) pitchEl.textContent = truck.pitch;
        if (rollEl) rollEl.textContent = truck.roll;
        if (shockEl) {
            shockEl.textContent = truck.shock;
            shockEl.className = parseFloat(truck.shock) > 0.5 ? 'gml-red' : 'gml-green';
        }

        const luxEl = document.getElementById('atmoLuxVal');
        const tempEl = document.getElementById('atmoTempVal');
        const humEl = document.getElementById('atmoHumidityVal');
        const dustEl = document.getElementById('atmoDustVal');

        if (luxEl) {
            luxEl.textContent = `${Math.round(truck.lux)} lx`;
            luxEl.className = truck.lux < 140 ? 'amc-val alert' : 'amc-val';
        }
        if (tempEl) tempEl.textContent = `${truck.temp.toFixed(1)} °C`;
        if (humEl) {
            humEl.textContent = `${truck.humidity.toFixed(1)} %RH`;
            humEl.className = truck.humidity > 85 ? 'amc-val warn' : 'amc-val';
        }
        if (dustEl) {
            dustEl.textContent = `${Math.round(truck.dust)} ppm`;
            dustEl.className = truck.dust > 320 ? 'amc-val alert' : 'amc-val';
        }

        drawHorizonGauge(parseFloat(truck.pitch) || 0, parseFloat(truck.roll) || 0);
    }

    function selectTruck(truckId) {
        if (!fleet[truckId]) return;
        selectedTruckId = truckId;
        localStorage.setItem('deepfog_selected_truck', truckId);
        if (window.DeepFogAudio) window.DeepFogAudio.select();

        renderFleetCards();
        updateSelectedRightPanel();

        if (window.DeepFog3D) {
            window.DeepFog3D.updateFleet(fleet, selectedTruckId);
        }
    }

    document.querySelectorAll('.truck-item-card').forEach(card => {
        card.addEventListener('click', () => selectTruck(card.getAttribute('data-truck')));
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectTruck(card.getAttribute('data-truck'));
            }
        });
    });

    // ============================================================
    // 4. GYRO HORIZON INCLINOMETER GAUGE
    // ============================================================
    const horizonCanvas = document.getElementById('gyroHorizonCanvas');
    const hCtx = horizonCanvas ? horizonCanvas.getContext('2d') : null;

    function drawHorizonGauge(pitchDeg = 8.4, rollDeg = -2.8) {
        if (!horizonCanvas || !hCtx) return;
        const w = horizonCanvas.width = 74;
        const h = horizonCanvas.height = 74;
        const r = w / 2;

        hCtx.clearRect(0, 0, w, h);
        hCtx.save();
        hCtx.beginPath();
        hCtx.arc(r, r, r - 1, 0, Math.PI * 2);
        hCtx.clip();

        hCtx.translate(r, r);
        hCtx.rotate((rollDeg * Math.PI) / 180);
        const pitchOffset = (pitchDeg / 30) * (r * 0.7);

        hCtx.fillStyle = '#0284c7';
        hCtx.fillRect(-r * 1.5, -r * 1.5 + pitchOffset, r * 3, r * 1.5);

        hCtx.fillStyle = '#b45309';
        hCtx.fillRect(-r * 1.5, pitchOffset, r * 3, r * 1.5);

        hCtx.beginPath();
        hCtx.moveTo(-r * 1.5, pitchOffset);
        hCtx.lineTo(r * 1.5, pitchOffset);
        hCtx.strokeStyle = '#ffffff';
        hCtx.lineWidth = 2;
        hCtx.stroke();

        for (let deg = -20; deg <= 20; deg += 10) {
            if (deg === 0) continue;
            const y = pitchOffset - (deg / 30) * (r * 0.7);
            const tickW = deg % 20 === 0 ? 15 : 9;
            hCtx.beginPath();
            hCtx.moveTo(-tickW, y);
            hCtx.lineTo(tickW, y);
            hCtx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            hCtx.lineWidth = 1.2;
            hCtx.stroke();
        }
        hCtx.restore();

        hCtx.beginPath();
        hCtx.moveTo(r - 13, r);
        hCtx.lineTo(r - 4, r);
        hCtx.moveTo(r + 4, r);
        hCtx.lineTo(r + 13, r);
        hCtx.moveTo(r, r - 5);
        hCtx.lineTo(r, r + 5);
        hCtx.strokeStyle = '#fbbf24';
        hCtx.lineWidth = 2.2;
        hCtx.stroke();
    }

    // ============================================================
    // 5. CAB VISION SIMULATION CANVAS
    // ============================================================
    const cabCanvas = document.getElementById('cabVisionCanvas');
    const cCtx = cabCanvas ? cabCanvas.getContext('2d') : null;
    let cabTick = 0;

    function resizeCabCanvas() {
        if (!cabCanvas) return;
        cabCanvas.width = cabCanvas.clientWidth || 340;
        cabCanvas.height = cabCanvas.clientHeight || 145;
    }
    window.addEventListener('resize', resizeCabCanvas);
    resizeCabCanvas();

    function drawCabVision() {
        if (!cabCanvas || !cCtx) return;
        const w = cabCanvas.width;
        const h = cabCanvas.height;
        if (!isPaused) cabTick += 0.05 * simSpeedMultiplier;

        cCtx.clearRect(0, 0, w, h);

        const isIR = nightOpsMode === 'IR';
        const isThermal = nightOpsMode === 'THERMAL';

        const skyGrad = cCtx.createLinearGradient(0, 0, 0, h);
        if (isIR) {
            skyGrad.addColorStop(0, '#040b10');
            skyGrad.addColorStop(0.5, '#0a1d1e');
            skyGrad.addColorStop(1, '#02070a');
        } else if (isThermal) {
            skyGrad.addColorStop(0, '#100318');
            skyGrad.addColorStop(0.5, '#2e0836');
            skyGrad.addColorStop(1, '#0d0214');
        } else {
            skyGrad.addColorStop(0, '#091526');
            skyGrad.addColorStop(0.6, '#132238');
            skyGrad.addColorStop(1, '#08101c');
        }
        cCtx.fillStyle = skyGrad;
        cCtx.fillRect(0, 0, w, h);

        const vanY = h * 0.40;
        const vanX = w * 0.52;

        cCtx.beginPath();
        cCtx.moveTo(vanX - 22, vanY);
        cCtx.lineTo(vanX + 22, vanY);
        cCtx.lineTo(w + 30, h);
        cCtx.lineTo(-30, h);
        cCtx.closePath();
        cCtx.fillStyle = isIR ? '#061614' : isThermal ? '#1a0520' : '#0f172a';
        cCtx.fill();

        cCtx.beginPath();
        cCtx.moveTo(vanX - 22, vanY);
        cCtx.lineTo(-20, h);
        cCtx.moveTo(vanX + 22, vanY);
        cCtx.lineTo(w + 20, h);
        cCtx.strokeStyle = isThermal ? '#f43f5e' : '#10b981';
        cCtx.lineWidth = 2;
        cCtx.stroke();

        const dashOffset = (cabTick * 26) % 30;
        cCtx.beginPath();
        cCtx.setLineDash([12, 18]);
        cCtx.lineDashOffset = -dashOffset;
        cCtx.moveTo(vanX, vanY);
        cCtx.lineTo(w * 0.5, h);
        cCtx.strokeStyle = isIR ? 'rgba(52, 211, 153, 0.5)' : 'rgba(245, 158, 11, 0.55)';
        cCtx.lineWidth = 2;
        cCtx.stroke();
        cCtx.setLineDash([]);

        if (fogZoneVisible) {
            const fogGrad = cCtx.createRadialGradient(vanX, vanY + 10, 5, vanX, vanY + 10, w * 0.65);
            fogGrad.addColorStop(0, isIR ? 'rgba(16, 185, 129, 0.18)' : 'rgba(226, 232, 240, 0.25)');
            fogGrad.addColorStop(0.55, isIR ? 'rgba(6, 78, 59, 0.28)' : 'rgba(148, 163, 184, 0.24)');
            fogGrad.addColorStop(1, 'transparent');
            cCtx.fillStyle = fogGrad;
            cCtx.fillRect(0, 0, w, h);
        }

        const truck = fleet[selectedTruckId];
        if (truck && (truck.danger || truck.radarDist < 28)) {
            const boxX = vanX - 28;
            const boxY = vanY + 8;
            const boxW = 56;
            const boxH = 30;

            cCtx.strokeStyle = '#ef4444';
            cCtx.lineWidth = 2;
            cCtx.strokeRect(boxX, boxY, boxW, boxH);

            cCtx.fillStyle = 'rgba(127, 29, 29, 0.85)';
            cCtx.fillRect(boxX - 28, boxY - 22, 118, 18);
            cCtx.font = 'bold 11px "JetBrains Mono", monospace';
            cCtx.fillStyle = '#fecaca';
            cCtx.fillText(`HAZARD ${Math.round(truck.radarDist)}m`, boxX - 22, boxY - 9);
        }

        cCtx.fillStyle = 'rgba(4, 9, 18, 0.78)';
        cCtx.fillRect(6, h - 24, 168, 18);
        cCtx.font = 'bold 11px "JetBrains Mono", monospace';
        cCtx.fillStyle = '#34d399';
        cCtx.fillText('ROAD EDGE: TRACKING', 12, h - 11);

        requestAnimationFrame(drawCabVision);
    }
    requestAnimationFrame(drawCabVision);

    // ============================================================
    // 6. 2D TACTICAL MINE HAUL RADAR CANVAS (ALTERNATE VIEW)
    // ============================================================
    const radarCanvas = document.getElementById('tacticalRadarCanvas');
    const rCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
    let radarAnimTick = 0;

    function resizeRadarCanvas() {
        if (!radarCanvas) return;
        radarCanvas.width = radarCanvas.clientWidth || 640;
        radarCanvas.height = radarCanvas.clientHeight || 380;
    }
    window.addEventListener('resize', resizeRadarCanvas);
    resizeRadarCanvas();

    function get2DRoadPoint(t, p0, p1, p2, p3) {
        if (t < 0.5) {
            const u = t * 2;
            const x = (1 - u) * (1 - u) * p0.x + 2 * (1 - u) * u * p1.x + u * u * p2.x;
            const y = (1 - u) * (1 - u) * p0.y + 2 * (1 - u) * u * p1.y + u * u * p2.y;
            return { x, y };
        }
        const u = (t - 0.5) * 2;
        const cp = { x: (p2.x + p3.x) * 0.5 + 30, y: p2.y - 25 };
        const x = (1 - u) * (1 - u) * p2.x + 2 * (1 - u) * u * cp.x + u * u * p3.x;
        const y = (1 - u) * (1 - u) * p2.y + 2 * (1 - u) * u * cp.y + u * u * p3.y;
        return { x, y };
    }

    function drawTacticalRadar() {
        requestAnimationFrame(drawTacticalRadar);
        if (!radarCanvas || !rCtx || activeMapView !== '2d') return;

        const w = radarCanvas.width;
        const h = radarCanvas.height;
        if (!isPaused) radarAnimTick += 0.02 * simSpeedMultiplier;

        rCtx.clearRect(0, 0, w, h);

        const bgGrad = rCtx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.45, w * 0.7);
        bgGrad.addColorStop(0, '#081224');
        bgGrad.addColorStop(0.6, '#050b16');
        bgGrad.addColorStop(1, '#03060c');
        rCtx.fillStyle = bgGrad;
        rCtx.fillRect(0, 0, w, h);

        const benches = [
            { rx: w * 0.46, ry: h * 0.43, label: 'BENCH #1' },
            { rx: w * 0.37, ry: h * 0.35, label: 'BENCH #2' },
            { rx: w * 0.28, ry: h * 0.26, label: 'BENCH #3' },
            { rx: w * 0.19, ry: h * 0.17, label: 'PIT FLOOR' }
        ];
        benches.forEach((b) => {
            rCtx.beginPath();
            rCtx.ellipse(w * 0.46, h * 0.50, b.rx, b.ry, -0.05, 0, Math.PI * 2);
            rCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
            rCtx.lineWidth = 1.2;
            rCtx.stroke();
            rCtx.font = 'bold 11px "JetBrains Mono", monospace';
            rCtx.fillStyle = 'rgba(203, 213, 225, 0.42)';
            rCtx.fillText(b.label, w * 0.46 - b.rx + 10, h * 0.50);
        });

        const p0 = { x: w * 0.15, y: h * 0.84 };
        const p1 = { x: w * 0.35, y: h * 0.65 };
        const p2 = { x: w * 0.49, y: h * 0.48 };
        const p3 = { x: w * 0.82, y: h * 0.24 };

        rCtx.beginPath();
        for (let i = 0; i <= 40; i++) {
            const pt = get2DRoadPoint(i / 40, p0, p1, p2, p3);
            if (i === 0) rCtx.moveTo(pt.x, pt.y);
            else rCtx.lineTo(pt.x, pt.y);
        }
        rCtx.strokeStyle = '#243248';
        rCtx.lineWidth = 22;
        rCtx.lineCap = 'round';
        rCtx.stroke();

        rCtx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        rCtx.lineWidth = 2;
        rCtx.setLineDash([6, 10]);
        rCtx.stroke();
        rCtx.setLineDash([]);

        rCtx.font = 'bold 12px "JetBrains Mono", monospace';
        rCtx.fillStyle = '#fbbf24';
        rCtx.fillText('CRUSHER HOPPER', p3.x - 60, p3.y - 24);

        if (fogZoneVisible) {
            const fogRad = Math.min(w, h) * 0.26;
            const fg = rCtx.createRadialGradient(p2.x, p2.y, 12, p2.x, p2.y, fogRad);
            fg.addColorStop(0, 'rgba(148, 163, 184, 0.28)');
            fg.addColorStop(1, 'transparent');
            rCtx.beginPath();
            rCtx.arc(p2.x, p2.y, fogRad, 0, Math.PI * 2);
            rCtx.fillStyle = fg;
            rCtx.fill();

            rCtx.font = 'bold 11px "JetBrains Mono", monospace';
            rCtx.fillStyle = '#e2e8f0';
            rCtx.fillText('DENSE FOG SECTOR', p2.x - 58, p2.y - 52);
        }

        if (rockSpillActive) {
            const rp = get2DRoadPoint(0.58, p0, p1, p2, p3);
            rCtx.font = '18px sans-serif';
            rCtx.fillText('⚠️', rp.x - 9, rp.y + 6);
            rCtx.font = 'bold 11px "JetBrains Mono", monospace';
            rCtx.fillStyle = '#fca5a5';
            rCtx.fillText('ROCK SPILL', rp.x - 32, rp.y - 16);
        }

        const positions = {};
        Object.values(fleet).forEach((t) => {
            positions[t.id] = get2DRoadPoint(t.progress, p0, p1, p2, p3);
        });

        // Draw V2V link
        rCtx.beginPath();
        rCtx.moveTo(positions['DF-02'].x, positions['DF-02'].y);
        rCtx.lineTo(positions['DF-01'].x, positions['DF-01'].y);
        rCtx.moveTo(positions['DF-02'].x, positions['DF-02'].y);
        rCtx.lineTo(positions['DF-03'].x, positions['DF-03'].y);
        rCtx.strokeStyle = 'rgba(16, 185, 129, 0.38)';
        rCtx.lineWidth = 1.5;
        rCtx.setLineDash([4, 6]);
        rCtx.stroke();
        rCtx.setLineDash([]);

        Object.values(fleet).forEach((t) => {
            const pt = positions[t.id];
            const isSel = t.id === selectedTruckId;
            const color = t.risk === 'HIGH' ? '#ef4444' : t.id === 'DF-03' ? '#38bdf8' : '#10b981';

            if (isSel) {
                const pulse = (radarAnimTick * 24) % 42;
                rCtx.beginPath();
                rCtx.arc(pt.x, pt.y, 18 + pulse, 0, Math.PI * 2);
                rCtx.strokeStyle = `rgba(251, 191, 36, ${0.75 * (1 - pulse / 42)})`;
                rCtx.lineWidth = 2;
                rCtx.stroke();
            }

            rCtx.beginPath();
            rCtx.arc(pt.x, pt.y, isSel ? 9 : 7, 0, Math.PI * 2);
            rCtx.fillStyle = color;
            rCtx.fill();
            rCtx.strokeStyle = '#ffffff';
            rCtx.lineWidth = 2;
            rCtx.stroke();

            rCtx.fillStyle = 'rgba(5, 9, 18, 0.85)';
            rCtx.fillRect(pt.x + 12, pt.y - 12, 118, 22);
            rCtx.font = 'bold 12px "JetBrains Mono", monospace';
            rCtx.fillStyle = '#ffffff';
            rCtx.fillText(`${t.id} ${Math.round(t.speed)}km/h`, pt.x + 16, pt.y + 3);
        });
    }
    requestAnimationFrame(drawTacticalRadar);

    // ============================================================
    // 7. 3D SATELLITE VIEW INITIALIZATION & CAMERA CONTROLS
    // ============================================================
    const mine3DContainer = document.getElementById('mine3DContainer');
    const btnView3D = document.getElementById('btnView3D');
    const btnView2D = document.getElementById('btnView2D');
    const camPresetGroup = document.getElementById('camPresetGroup');
    const hudCamLabel = document.getElementById('hudCamLabel');
    const satSourceBadge = document.getElementById('satSourceBadge');

    function setMapView(view) {
        activeMapView = view === '2d' ? '2d' : '3d';
        if (mine3DContainer) mine3DContainer.style.display = activeMapView === '3d' ? 'block' : 'none';
        if (radarCanvas) radarCanvas.style.display = activeMapView === '2d' ? 'block' : 'none';
        if (camPresetGroup) camPresetGroup.style.display = activeMapView === '3d' ? 'flex' : 'none';

        if (btnView3D) btnView3D.classList.toggle('active', activeMapView === '3d');
        if (btnView2D) btnView2D.classList.toggle('active', activeMapView === '2d');

        if (window.DeepFog3D) {
            window.DeepFog3D.setActive(activeMapView === '3d');
        }
        if (activeMapView === '2d') {
            resizeRadarCanvas();
            if (hudCamLabel) hudCamLabel.textContent = '2D TACTICAL RADAR';
        } else {
            if (hudCamLabel) hudCamLabel.textContent = `3D SATELLITE • ${activeCamMode.toUpperCase()}`;
        }
    }

    function setCameraMode(mode) {
        activeCamMode = mode;
        setMapView('3d');
        if (window.DeepFog3D) window.DeepFog3D.setCameraMode(mode);
        document.querySelectorAll('[data-cam]').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-cam') === mode);
        });
        if (hudCamLabel) hudCamLabel.textContent = `3D SATELLITE • ${mode.toUpperCase()}`;
    }

    if (mine3DContainer && window.DeepFog3D) {
        const ok = window.DeepFog3D.init(mine3DContainer, {
            selectedTruckId,
            onSelectTruck: (id) => selectTruck(id),
            onStatusChange: (st) => {
                if (st.satelliteStatus && satSourceBadge) {
                    satSourceBadge.textContent = st.satelliteStatus;
                }
            }
        });
        if (!ok) {
            setMapView('2d');
            if (satSourceBadge) satSourceBadge.textContent = '2D RADAR MODE (NO WEBGL)';
        } else {
            window.DeepFog3D.setFog(fogZoneVisible);
            window.DeepFog3D.setRockSpill(rockSpillActive);
            window.DeepFog3D.setVisualMode(nightOpsMode);
            window.DeepFog3D.updateFleet(fleet, selectedTruckId);
        }
    }

    if (btnView3D) btnView3D.addEventListener('click', () => setMapView('3d'));
    if (btnView2D) btnView2D.addEventListener('click', () => setMapView('2d'));

    document.querySelectorAll('[data-cam]').forEach((btn) => {
        btn.addEventListener('click', () => setCameraMode(btn.getAttribute('data-cam')));
    });

    const btnZoomIn = document.getElementById('btnZoomIn');
    const btnZoomOut = document.getElementById('btnZoomOut');
    if (btnZoomIn) btnZoomIn.addEventListener('click', () => window.DeepFog3D && window.DeepFog3D.zoomIn());
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => window.DeepFog3D && window.DeepFog3D.zoomOut());

    // ============================================================
    // 8. LIVE SIMULATION TICK & SENSOR ALERT ENGINE
    // ============================================================
    const liveAlertBanner = document.getElementById('liveAlertBanner');
    const liveAlertText = document.getElementById('liveAlertText');

    function evaluateFleetSimulation(dtSec) {
        Object.values(fleet).forEach((t) => {
            // Advance truck smoothly along haul road
            if (!isPaused) {
                const step = (t.speed / 2600) * dtSec * simSpeedMultiplier;
                t.progress += step * t.dir;
                if (t.progress >= 0.93) {
                    t.progress = 0.93;
                    t.dir = -1;
                } else if (t.progress <= 0.08) {
                    t.progress = 0.08;
                    t.dir = 1;
                }
            }

            // Determine sector & environmental readings from position
            const inFogSector = fogZoneVisible && t.progress > 0.36 && t.progress < 0.65;
            const nearRockSpill = rockSpillActive && Math.abs(t.progress - 0.58) < 0.14;

            if (t.progress < 0.33) t.location = 'Bench #4 Shovel';
            else if (t.progress < 0.66) t.location = inFogSector ? 'S-Curve Fog Zone' : 'Sector 2 Switchback';
            else t.location = t.dir > 0 ? 'Ramp #2 Uphill' : 'Crusher Descent';

            // Environmental telemetry
            t.lux = inFogSector ? 105 + Math.sin(Date.now() * 0.002) * 18 : 260 + Math.sin(Date.now() * 0.001 + t.progress * 10) * 35;
            t.humidity = inFogSector ? 90.5 + Math.sin(Date.now() * 0.001) * 2.1 : 60.0 + Math.sin(t.progress * 6) * 5;
            t.dust = inFogSector ? 430 + Math.round(Math.sin(Date.now() * 0.003) * 35) : 145 + Math.round(Math.sin(t.progress * 8) * 30);

            // Speed & Safe Speed calculation
            const targetSpeed = emergencySlowActive ? 14 : t.baseSpeed;
            t.speed += (targetSpeed - t.speed) * 0.25;

            t.safeSpeed = inFogSector ? 22 : t.progress > 0.66 ? 36 : 28;
            if (nearRockSpill) t.safeSpeed = 12;

            // Proximity / Obstacle distance
            if (nearRockSpill) {
                t.radarDist = 13 + Math.abs(t.progress - 0.58) * 60;
                t.roadClearance = 1.1;
            } else if (inFogSector && t.id === 'DF-02' && !emergencySlowActive) {
                t.radarDist = 18 + Math.sin(Date.now() * 0.002) * 3;
                t.roadClearance = 1.4;
            } else {
                t.radarDist = t.id === 'DF-01' ? 84 : t.id === 'DF-03' ? 48 : 42;
                t.roadClearance = 2.8;
            }

            // IMU Slope Pitch / Roll
            const grade = t.progress > 0.62 ? 8.4 : t.progress > 0.32 ? 6.2 : 2.1;
            t.pitch = `${t.dir > 0 ? '+' : '-'}${grade.toFixed(1)}°`;
            const rollDeg = inFogSector ? -3.4 : -1.2;
            t.roll = `${rollDeg.toFixed(1)}°`;
            t.shock = nearRockSpill ? '0.68 G' : '0.11 G';

            // Composite Risk Evaluation
            const overspeed = t.speed > t.safeSpeed + 6;
            const closeObstacle = t.radarDist < 22;
            if (closeObstacle || (inFogSector && overspeed)) {
                t.risk = 'HIGH';
                t.danger = true;
            } else if (inFogSector || overspeed || t.dust > 380) {
                t.risk = 'MEDIUM';
                t.danger = false;
            } else {
                t.risk = 'LOW';
                t.danger = false;
            }
        });

        renderFleetCards();
        updateSelectedRightPanel();
        if (window.DeepFog3D) {
            window.DeepFog3D.updateFleet(fleet, selectedTruckId);
        }
        checkAndDispatchSensorAlerts();
    }

    function checkAndDispatchSensorAlerts() {
        const prioritized = [fleet[selectedTruckId], ...Object.values(fleet)].filter(Boolean);
        let topBanner = null;

        for (const t of prioritized) {
            if (rockSpillActive && Math.abs(t.progress - 0.58) < 0.16) {
                const msg = `Critical Alert! Rock spill obstacle ${Math.round(t.radarDist)} meters ahead of ${t.id}. Reduce speed to ${Math.round(t.safeSpeed)} kilometers per hour.`;
                topBanner = `${t.id} HIGH RISK: Rock Spill Obstacle (${Math.round(t.radarDist)}m) — Slow to ${Math.round(t.safeSpeed)} km/h`;
                if (window.DeepFogVoice) {
                    window.DeepFogVoice.notifySensorAlert({
                        key: `${t.id}-ROCK`,
                        severity: 'HIGH',
                        spokenText: msg
                    });
                }
                break;
            }

            if (t.risk === 'HIGH') {
                const reason = t.radarDist < 25 ? `close obstacle at ${Math.round(t.radarDist)} meters` : `dense fog and overspeed at ${Math.round(t.speed)} kilometers per hour`;
                const msg = `Warning! ${t.id} in ${t.location} reports ${reason}. Recommended safe speed is ${Math.round(t.safeSpeed)} kilometers per hour.`;
                topBanner = `${t.id} HIGH RISK: ${t.location} (${Math.round(t.speed)} km/h vs ${Math.round(t.safeSpeed)} safe)`;
                if (window.DeepFogVoice) {
                    window.DeepFogVoice.notifySensorAlert({
                        key: `${t.id}-HIGH`,
                        severity: 'HIGH',
                        spokenText: msg
                    });
                }
                break;
            }

            if (t.dust > 420 && !topBanner) {
                topBanner = `${t.id} CAUTION: High Dust/Smoke (${Math.round(t.dust)} ppm) in ${t.location}`;
            }
        }

        if (liveAlertBanner && liveAlertText) {
            if (topBanner) {
                liveAlertBanner.classList.add('visible');
                liveAlertText.textContent = topBanner;
            } else {
                liveAlertBanner.classList.remove('visible');
            }
        }
    }

    setInterval(() => evaluateFleetSimulation(0.35), 350);

    // Optional Non-Blocking Backend Sync (when served via http://localhost:4000)
    async function tryBackendSync() {
        if (window.location.protocol === 'file:' || window.location.hostname.endsWith('github.io')) return;
        try {
            const resp = await fetch('/api/dashboard');
            if (!resp.ok) return;
            const json = await resp.json();
            if (json && json.success && json.data && Array.isArray(json.data.vehicles)) {
                let realCount = 0;
                json.data.vehicles.forEach((vObj) => {
                    const id = vObj.vehicle?.vehicle_id;
                    const r = vObj.latestReading;
                    if (id && fleet[id] && r && r.source === 'REAL') {
                        realCount++;
                        fleet[id].temp = r.temperature ?? fleet[id].temp;
                        fleet[id].humidity = r.humidity ?? fleet[id].humidity;
                        fleet[id].dust = r.gas_level ?? fleet[id].dust;
                        fleet[id].lux = r.light_level ?? fleet[id].lux;
                        fleet[id].radarDist = r.distance ? r.distance / 100 : fleet[id].radarDist;
                        fleet[id].source = 'REAL';
                    }
                });
                const srcEl = document.getElementById('hdrDataSource');
                if (srcEl) {
                    srcEl.textContent = realCount > 0 ? 'ESP32 REAL' : 'API + 3D SIM';
                }
            }
        } catch (e) {
            // Standalone offline simulation continues seamlessly
        }
    }
    tryBackendSync();
    setInterval(tryBackendSync, 5000);

    // ============================================================
    // 9. LIVE V2V RADIO PACKET STREAM & CONSOLE TABS
    // ============================================================
    const terminalEl = document.getElementById('terminalLogContainer');
    const packets = [
        { time: '02:12:47', sender: 'DF-02', dest: 'DF-01', msg: 'PROXIMITY_PING: Fog bank active on Switchback (Vis: 22m)' },
        { time: '02:12:43', sender: 'DF-03', dest: 'CONTROL', msg: 'SHOVEL_LINK: Bench #4 loading cycle nominal' },
        { time: '02:12:38', sender: 'DF-01', dest: 'ALL', msg: 'RADAR_STATUS: Ramp #2 uphill clear (86m)' }
    ];

    function pushPacket(sender, dest, msg) {
        packets.unshift({ time: getUtcTimeStr(), sender, dest, msg });
        if (packets.length > 30) packets.pop();
        renderTerminal();
    }

    function renderTerminal() {
        if (!terminalEl) return;
        if (activeTab === 'v2v') {
            terminalEl.innerHTML = packets.map(p => `
                <div class="packet-log-line">
                    <span class="pl-time">[${p.time}]</span>
                    <span class="pl-sender">${p.sender}</span>
                    <span class="pl-arrow">&rarr;</span>
                    <span class="pl-dest">${p.dest}</span>
                    <span class="pl-msg">${p.msg}</span>
                </div>
            `).join('');
        } else if (activeTab === 'blackbox') {
            terminalEl.innerHTML = `
                <div class="packet-log-line" style="color:#fbbf24;">
                    <span>[BLACK BOX]</span> <strong>MicroSD Safety Event Recorder Active</strong>
                </div>
                <div class="packet-log-line">
                    <span class="pl-time">[${getUtcTimeStr()}]</span>
                    <span style="color:#f87171;">${selectedTruckId} TELEMETRY:</span>
                    <span>Speed ${Math.round(fleet[selectedTruckId].speed)} km/h | Safe ${Math.round(fleet[selectedTruckId].safeSpeed)} km/h | Dist ${Math.round(fleet[selectedTruckId].radarDist)}m</span>
                </div>
                <div class="packet-log-line">
                    <span class="pl-time">[AUDIT]</span>
                    <span style="color:#34d399;">CRC32 CHECK:</span>
                    <span>IMU Pitch ${fleet[selectedTruckId].pitch}, Dust ${Math.round(fleet[selectedTruckId].dust)} ppm logged.</span>
                </div>
            `;
        } else if (activeTab === 'diagnostics') {
            terminalEl.innerHTML = `
                <div class="packet-log-line" style="color:#34d399;">
                    <span>[ESP32]</span> <strong>Dual-Core Edge Hardware Health: ALL SENSORS ONLINE</strong>
                </div>
                <div class="packet-log-line">
                    <span class="pl-time">[ESP32-A]</span>
                    <span>LDR (GPIO 35) + MQ-2 (GPIO 34) + DHT11 (GPIO 4) + Ultrasonic (GPIO 5/18) + MPU-6050 (I2C) @ 5 Hz</span>
                </div>
                <div class="packet-log-line">
                    <span class="pl-time">[ESP32-B]</span>
                    <span>NEO-6M GPS (UART2) + SSD1306 OLED + 85dB Buzzer + 5.9 GHz V2V Radio (14 pkts/s)</span>
                </div>
            `;
        }
    }
    renderTerminal();

    setInterval(() => {
        if (isPaused || activeTab !== 'v2v') return;
        const templates = [
            { sender: 'DF-02', dest: 'DF-01', msg: `PROXIMITY_PING: Distance ahead ${Math.round(fleet['DF-02'].radarDist)}m` },
            { sender: 'DF-01', dest: 'ALL', msg: `RADAR_STATUS: ${fleet['DF-01'].location} (${Math.round(fleet['DF-01'].speed)} km/h)` },
            { sender: 'DF-03', dest: 'CONTROL', msg: `GPS_SYNC: ${fleet['DF-03'].location} — Risk ${fleet['DF-03'].risk}` }
        ];
        const t = templates[Math.floor(Math.random() * templates.length)];
        pushPacket(t.sender, t.dest, t.msg);
    }, 3500);

    document.querySelectorAll('.ttp-tab').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
            document.querySelectorAll('.ttp-tab').forEach(b => b.classList.remove('active'));
            tabBtn.classList.add('active');
            activeTab = tabBtn.getAttribute('data-tab');
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
            renderTerminal();
        });
    });

    // ============================================================
    // 10. EMERGENCY INTERVENTION & TACTICAL CONTROLS
    // ============================================================
    function triggerEmergencySlow() {
        emergencySlowActive = true;
        if (window.DeepFogAudio) window.DeepFogAudio.warning();
        evaluateFleetSimulation(0);
        pushPacket('CONTROL', 'ALL_FLEET', '⚠️ ALL-FLEET SLOWDOWN COMMANDED (Safe Cap: 14 km/h)');
        return 'All-fleet emergency slowdown activated. Fleet speed capped at 14 kilometers per hour.';
    }

    function triggerResumeCruise() {
        emergencySlowActive = false;
        if (window.DeepFogAudio) window.DeepFogAudio.affirmative();
        evaluateFleetSimulation(0);
        pushPacket('CONTROL', 'ALL_FLEET', '✔ AUTO CRUISE RESUMED: Normal haul speeds active');
        return 'Auto cruise resumed for all haul trucks.';
    }

    const btnEmergencySlow = document.getElementById('btnEmergencySlow');
    const btnResumeCruise = document.getElementById('btnResumeCruise');
    if (btnEmergencySlow) btnEmergencySlow.addEventListener('click', triggerEmergencySlow);
    if (btnResumeCruise) btnResumeCruise.addEventListener('click', triggerResumeCruise);

    const btnPause = document.getElementById('btnPauseSim');
    const chkFog = document.getElementById('chkFogZone');
    const btnRock = document.getElementById('btnRockSpill');
    const btnSpeed = document.getElementById('btnSpeedMultiplier');

    function setPausedState(val) {
        isPaused = !!val;
        if (window.DeepFogAudio) window.DeepFogAudio.toggle(!isPaused);
        if (window.DeepFog3D) window.DeepFog3D.setPaused(isPaused);
        const icon = document.getElementById('pauseIcon');
        const lbl = document.getElementById('pauseLabel');
        if (icon) icon.textContent = isPaused ? '▶' : '⏸';
        if (lbl) lbl.textContent = isPaused ? 'Resume' : 'Pause';
    }
    if (btnPause) btnPause.addEventListener('click', () => setPausedState(!isPaused));

    function setFogState(val) {
        fogZoneVisible = !!val;
        localStorage.setItem('deepfog_fog_zone', fogZoneVisible);
        if (chkFog) chkFog.checked = fogZoneVisible;
        if (window.DeepFog3D) window.DeepFog3D.setFog(fogZoneVisible);
        const atmoEl = document.getElementById('hdrAtmosphere');
        if (atmoEl) atmoEl.textContent = fogZoneVisible ? 'MODERATE FOG (38%)' : 'CLEAR (95%)';
        evaluateFleetSimulation(0);
    }
    if (chkFog) {
        chkFog.checked = fogZoneVisible;
        chkFog.addEventListener('change', (e) => {
            if (window.DeepFogAudio) window.DeepFogAudio.toggle(e.target.checked);
            setFogState(e.target.checked);
        });
    }

    function setRockSpillState(val) {
        rockSpillActive = !!val;
        if (window.DeepFog3D) window.DeepFog3D.setRockSpill(rockSpillActive);
        if (btnRock) {
            btnRock.style.borderColor = rockSpillActive ? '#ef4444' : '';
            btnRock.style.background = rockSpillActive ? 'rgba(239, 68, 68, 0.25)' : '';
            btnRock.style.color = rockSpillActive ? '#fca5a5' : '#fbbf24';
        }
        evaluateFleetSimulation(0);
        if (rockSpillActive) {
            pushPacket('SENSOR', 'ALL', '⚠️ ROCK SPILL HAZARD DETECTED ON SWITCHBACK');
        }
    }
    if (btnRock) {
        btnRock.addEventListener('click', () => {
            if (window.DeepFogAudio) window.DeepFogAudio.toggle(!rockSpillActive);
            setRockSpillState(!rockSpillActive);
        });
    }

    if (btnSpeed) {
        btnSpeed.addEventListener('click', () => {
            if (simSpeedMultiplier === 1) simSpeedMultiplier = 2;
            else if (simSpeedMultiplier === 2) simSpeedMultiplier = 5;
            else simSpeedMultiplier = 1;
            btnSpeed.querySelector('span').textContent = `${simSpeedMultiplier}x`;
            if (window.DeepFog3D) window.DeepFog3D.setMultiplier(simSpeedMultiplier);
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
        });
    }

    const nightSelect = document.getElementById('nightOpsSelect');
    if (nightSelect) {
        nightSelect.value = nightOpsMode;
        nightSelect.addEventListener('change', (e) => {
            nightOpsMode = e.target.value;
            localStorage.setItem('deepfog_night_mode', nightOpsMode);
            if (window.DeepFog3D) window.DeepFog3D.setVisualMode(nightOpsMode);
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
        });
    }

    const dashSoundBtn = document.getElementById('dashSoundBtn');
    if (dashSoundBtn) {
        dashSoundBtn.addEventListener('click', () => {
            if (window.DeepFogAudio) {
                const active = window.DeepFogAudio.toggleMute();
                dashSoundBtn.classList.toggle('muted', !active);
            }
        });
    }

    const fsBtn = document.getElementById('dashFullscreenBtn');
    if (fsBtn) {
        fsBtn.addEventListener('click', () => {
            if (window.DeepFogAudio) window.DeepFogAudio.touch();
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
            } else {
                document.exitFullscreen().catch(() => {});
            }
        });
    }

    // ============================================================
    // 11. SENSORS & COMPONENTS SIMPLE GUIDE TRIGGERS
    // ============================================================
    function openSimpleGuide() {
        if (window.DeepFogComponents) {
            window.DeepFogComponents.openGuideModal(fleet[selectedTruckId]);
        }
    }
    const btnComponentsGuide = document.getElementById('btnComponentsGuide');
    if (btnComponentsGuide) btnComponentsGuide.addEventListener('click', openSimpleGuide);
    document.querySelectorAll('[data-open-guide]').forEach((btn) => {
        btn.addEventListener('click', openSimpleGuide);
    });

    // ============================================================
    // 12. VOICE ASSISTANT MOUNTING & DASHBOARD COMMANDS
    // ============================================================
    const dashVoiceMount = document.getElementById('dashVoiceMount');
    if (dashVoiceMount && window.DeepFogVoice) {
        window.DeepFogVoice.mountWidget(dashVoiceMount, {
            selectTruck: (id) => {
                selectTruck(id);
                const t = fleet[id];
                return `Selected ${t.id} ${t.name} at ${t.location}. Risk is ${t.risk}, speed ${Math.round(t.speed)} kilometers per hour.`;
            },
            emergencySlow: triggerEmergencySlow,
            resumeCruise: triggerResumeCruise,
            setMapView,
            setCameraMode,
            zoom3D: (dir) => {
                if (window.DeepFog3D) {
                    if (dir === 'in') window.DeepFog3D.zoomIn();
                    else window.DeepFog3D.zoomOut();
                }
            },
            setFog: setFogState,
            toggleFog: () => { setFogState(!fogZoneVisible); return fogZoneVisible; },
            setRockSpill: setRockSpillState,
            toggleRockSpill: () => { setRockSpillState(!rockSpillActive); return rockSpillActive; },
            setPaused: setPausedState,
            stepTextSize: (dir) => {
                scaleIndex = Math.max(0, Math.min(SCALES.length - 1, scaleIndex + dir));
                return applyTextScale();
            },
            setTheme: (mode) => applyTheme(mode),
            openComponentsGuide: openSimpleGuide,
            goHome: () => { window.location.href = 'index.html'; },
            getFleetSummary: () => {
                const highCount = Object.values(fleet).filter(t => t.risk === 'HIGH').length;
                const fogTxt = fogZoneVisible ? 'moderate fog in Sector 2' : 'clear pit visibility';
                return `3 haul trucks are active with ${fogTxt}. ${highCount > 0 ? `${highCount} truck is at high risk.` : 'All trucks are operating safely.'}`;
            },
            getSensorSummary: () => {
                const t = fleet[selectedTruckId];
                return `${t.id} sensors: speed ${Math.round(t.speed)}, safe limit ${Math.round(t.safeSpeed)} kilometers per hour, obstacle ${Math.round(t.radarDist)} meters, light ${Math.round(t.lux)} lux, temperature ${t.temp.toFixed(1)} degrees, humidity ${t.humidity.toFixed(0)} percent, dust ${Math.round(t.dust)} ppm, pitch ${t.pitch}.`;
            },
            getAlertSummary: () => {
                const highTrucks = Object.values(fleet).filter(t => t.risk === 'HIGH');
                if (highTrucks.length === 0 && !rockSpillActive) {
                    return 'No critical sensor alerts right now. All trucks are within safe limits.';
                }
                const list = highTrucks.map(t => `${t.id} at ${t.location}, distance ${Math.round(t.radarDist)} meters`).join('; ');
                return `Active alerts: ${rockSpillActive ? 'Rock spill on haul road. ' : ''}${list}`;
            }
        });
    }

    // Initial UI render
    selectTruck(selectedTruckId);
    evaluateFleetSimulation(0);
})();
