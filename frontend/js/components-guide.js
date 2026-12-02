/**
 * DEEPFOG — Simple Sensors & Components Guide
 * Shared plain-English explanations of every sensor and hardware part
 * used in the DEEPFOG project, usable on both Home & Control Room pages.
 *
 * Exposes window.DeepFogComponents
 */
window.DeepFogComponents = (() => {
    'use strict';

    const COMPONENTS = [
        {
            id: 'esp32',
            icon: '🧠',
            name: 'ESP32 DevKit V1',
            role: 'Main On-Vehicle Brain',
            pin: 'Dual-Core 240 MHz Wi-Fi',
            simple: 'Mini computer mounted inside the truck cab. Reads all sensors 5 times per second, checks for danger instantly, and sends live updates to the control room.',
            safety: 'Keeps working locally even if mine Wi-Fi drops in deep pits.',
            liveKey: 'status'
        },
        {
            id: 'ldr',
            icon: '🌫️',
            name: 'LDR Light Sensor',
            role: 'Fog & Visibility Eye',
            pin: 'GPIO 35 (Analog)',
            simple: 'Measures how bright or dim the haul road is around the vehicle.',
            safety: 'Drops sharply during dense fog or heavy dust clouds so drivers get an early low-visibility warning.',
            liveKey: 'lux'
        },
        {
            id: 'mq2',
            icon: '💨',
            name: 'MQ-2 Gas & Smoke Sensor',
            role: 'Air Quality Nose',
            pin: 'GPIO 34 (Analog)',
            simple: 'Detects smoke, carbon monoxide, diesel exhaust, and blast dust fumes.',
            safety: 'Warns operators before toxic gases get trapped inside deep open-pit benches.',
            liveKey: 'dust'
        },
        {
            id: 'dht11',
            icon: '🌡️',
            name: 'DHT11 Temp & Humidity',
            role: 'Weather & Fog Checker',
            pin: 'GPIO 4 (Digital)',
            simple: 'Measures surrounding air temperature (°C) and moisture humidity (%RH).',
            safety: 'High humidity (>85%) plus low light proves real fog rather than normal night darkness.',
            liveKey: 'climate'
        },
        {
            id: 'hcsr04',
            icon: '📏',
            name: 'HC-SR04 Ultrasonic / Radar',
            role: 'Obstacle Distance Guard',
            pin: 'GPIO 5 / 18 + 77 GHz Radar',
            simple: 'Sends waves forward to measure exact distance to boulders, rock berms, or trucks ahead.',
            safety: 'Triggers an instant danger alarm when something is too close in poor visibility.',
            liveKey: 'distance'
        },
        {
            id: 'mpu6050',
            icon: '⚖️',
            name: 'MPU-6050 Tilt & Motion IMU',
            role: 'Balance & Crash Sensor',
            pin: 'I2C (GPIO 21 / 22)',
            simple: 'Tracks uphill/downhill ramp slope, side rollover tilt, and sudden hard braking.',
            safety: 'Protects massive 240-ton haul trucks from tipping over near steep mine edges.',
            liveKey: 'imu'
        },
        {
            id: 'sw420',
            icon: '〰️',
            name: 'SW-420 Vibration Sensor',
            role: 'Road Roughness Detector',
            pin: 'GPIO 32 (Digital)',
            simple: 'Feels ground shaking caused by potholes, washboard roads, or heavy engine shock.',
            safety: 'Helps tell a bumpy road apart from a real collision or unstable bench edge.',
            liveKey: 'shock'
        },
        {
            id: 'gps',
            icon: '🛰️',
            name: 'NEO-6M GPS Module',
            role: 'Live Map Tracker',
            pin: 'UART2 (GPIO 16 / 17)',
            simple: 'Reads satellite signals to pinpoint each truck’s latitude and longitude in the pit.',
            safety: 'Lets dispatchers watch every haul truck move live on the 3D satellite mine map.',
            liveKey: 'gps'
        },
        {
            id: 'cab_alert',
            icon: '🔔',
            name: 'SSD1306 OLED + 85dB Buzzer',
            role: 'In-Cab Driver Warning',
            pin: 'I2C OLED + GPIO 2 Buzzer',
            simple: 'A bright mini dashboard screen and loud alarm mounted right beside the driver.',
            safety: 'Gives instant visual and sound warnings inside the cab with zero network delay.',
            liveKey: 'risk'
        },
        {
            id: 'cam_v2v',
            icon: '📡',
            name: 'ESP32-CAM & V2V Radio',
            role: 'Road Edge & Truck Link',
            pin: 'OV2640 + 5.9 GHz Mesh',
            simple: 'Tracks road lane edges in fog and shares danger alerts directly truck-to-truck.',
            safety: 'If a lead truck spots a rock spill or fog bank, trailing trucks slow down early.',
            liveKey: 'v2v'
        }
    ];

    function formatLiveBadge(liveKey, truck) {
        if (!truck) return '';
        switch (liveKey) {
            case 'lux': return `Live (${truck.id}): ${truck.lux} lx`;
            case 'dust': return `Live (${truck.id}): ${truck.dust} ppm`;
            case 'climate': return `Live (${truck.id}): ${truck.temp}°C · ${truck.humidity}% RH`;
            case 'distance': return `Live (${truck.id}): ${truck.radarDist} m ahead`;
            case 'imu': return `Live (${truck.id}): Pitch ${truck.pitch}, Roll ${truck.roll}`;
            case 'shock': return `Live (${truck.id}): ${truck.shock}`;
            case 'gps': return `Live (${truck.id}): ${truck.location}`;
            case 'risk': return `Status (${truck.id}): ${truck.risk} RISK`;
            case 'v2v': return `Mesh: 14 pkts/sec Active`;
            default: return `ESP32 Fusion: ONLINE`;
        }
    }

    function renderGridHTML(truck = null) {
        return `
            <div class="simple-how-banner">
                <div class="shb-step"><span>1</span><strong>Sense</strong><small>7 sensors watch fog, gas, obstacles, tilt &amp; GPS</small></div>
                <div class="shb-arrow">→</div>
                <div class="shb-step"><span>2</span><strong>Combine</strong><small>ESP32 blends readings to avoid false alarms</small></div>
                <div class="shb-arrow">→</div>
                <div class="shb-step"><span>3</span><strong>Warn</strong><small>Cab buzzer, 3D satellite map &amp; Voice Alerts</small></div>
            </div>
            <div class="components-simple-grid">
                ${COMPONENTS.map(c => {
                    const liveText = formatLiveBadge(c.liveKey, truck);
                    return `
                        <article class="component-simple-card">
                            <div class="csc-header">
                                <span class="csc-icon" aria-hidden="true">${c.icon}</span>
                                <div class="csc-titles">
                                    <h4 class="csc-name">${c.name}</h4>
                                    <span class="csc-role">${c.role}</span>
                                </div>
                                <span class="csc-pin">${c.pin}</span>
                            </div>
                            <p class="csc-simple"><strong>What it does:</strong> ${c.simple}</p>
                            <p class="csc-safety"><strong>Why it matters:</strong> ${c.safety}</p>
                            ${liveText ? `<div class="csc-live-badge">${liveText}</div>` : ''}
                        </article>
                    `;
                }).join('')}
            </div>
        `;
    }

    function openGuideModal(truck = null) {
        let overlay = document.getElementById('componentsGuideModal');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'componentsGuideModal';
            overlay.className = 'modal-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-label', 'Sensors and Components Simple Guide');
            overlay.innerHTML = `
                <div class="modal-card modal-card-wide">
                    <div class="modal-header">
                        <div class="modal-title">🔧 Sensors &amp; Hardware Components — Simple Guide</div>
                        <button type="button" class="modal-close-btn" id="cgCloseBtn" aria-label="Close guide">&times;</button>
                    </div>
                    <div class="modal-body" id="cgModalBody"></div>
                    <div class="modal-footer">
                        <button type="button" class="ctrl-btn-accessible" id="cgSpeakBtn">🔊 Read Summary Aloud</button>
                        <button type="button" class="ctrl-btn-accessible primary" id="cgDismissBtn">Close Guide</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);

            const close = () => {
                overlay.classList.remove('open');
                overlay.setAttribute('aria-hidden', 'true');
                if (window.DeepFogAudio) window.DeepFogAudio.touch();
            };
            overlay.querySelector('#cgCloseBtn').addEventListener('click', close);
            overlay.querySelector('#cgDismissBtn').addEventListener('click', close);
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
            overlay.querySelector('#cgSpeakBtn').addEventListener('click', () => {
                if (window.DeepFogVoice) {
                    window.DeepFogVoice.speak(
                        'DEEPFOG mounts on mining haul trucks using an ESP32 brain. An LDR light sensor and DHT11 climate sensor spot dense fog. The MQ-2 sniffs smoke and dust. Ultrasonic and 77 gigahertz radar watch obstacles ahead. MPU-6050 and SW-420 detect steep slopes and bumpy roads, while GPS tracks trucks on the 3D satellite map and warns drivers via the cab buzzer and voice alerts.',
                        { force: true }
                    );
                }
            });
        }

        const body = overlay.querySelector('#cgModalBody');
        body.innerHTML = renderGridHTML(truck);
        overlay.classList.add('open');
        overlay.setAttribute('aria-hidden', 'false');
        if (window.DeepFogAudio) window.DeepFogAudio.select();
    }

    return {
        COMPONENTS,
        renderGridHTML,
        openGuideModal
    };
})();
