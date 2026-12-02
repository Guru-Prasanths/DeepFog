/**
 * DEEPFOG — Realistic 3D Mining Area & Haul Vehicle Satellite View
 * Uses Three.js (offline-capable UMD bundle) + Esri World Imagery Satellite Tiles
 * with a procedural open-cast iron ore satellite fallback texture.
 *
 * Exposes window.DeepFog3D
 */
window.DeepFog3D = (() => {
    'use strict';

    const MINE_CENTER = { lat: 22.1466, lng: 85.4988, zoom: 16 };
    const TERRAIN_SIZE = 240;
    const TERRAIN_SEGMENTS = 120;

    let container = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let controls = null;
    let animFrameId = null;
    let resizeObserver = null;
    let isInitialized = false;
    let isActive = true;

    // Scene state references
    let terrainMesh = null;
    let terrainTexture = null;
    let satelliteLoaded = false;
    let ambientLight = null;
    let sunLight = null;
    let hemiLight = null;

    let roadCurve = null;
    let fogGroup = null;
    let fogSprites = [];
    let rockSpillGroup = null;
    let v2vGroup = null;
    let v2vPulses = [];
    let selectionRing = null;

    const truckMeshes = {};
    const truckStateCache = {};
    let selectedTruckId = 'DF-02';
    let cameraMode = 'orbit'; // 'orbit' | 'follow' | 'top' | 'cab'
    let visualMode = 'IR';    // 'IR' | 'NORMAL' | 'THERMAL' | 'MESH'
    let fogEnabled = true;
    let rockSpillEnabled = false;
    let paused = false;
    let simMultiplier = 1;
    let onTruckSelectCallback = null;
    let onStatusChangeCallback = null;

    const raycaster = typeof THREE !== 'undefined' ? new THREE.Raycaster() : null;
    const pointer = typeof THREE !== 'undefined' ? new THREE.Vector2() : null;
    let pointerDownPos = { x: 0, y: 0 };

    // ============================================================
    // ROAD SPLINE & TERRACED OPEN-CAST TERRAIN MATH
    // ============================================================
    function buildRoadSpline() {
        // Pit Floor (-70, 58) -> Switchback Fog Curve (-8, 12) -> Ramp #2 (38, -24) -> Crusher (78, -62)
        const rawPoints = [
            new THREE.Vector3(-76, 0, 62),
            new THREE.Vector3(-56, 0, 50),
            new THREE.Vector3(-40, 0, 26),
            new THREE.Vector3(-18, 0, 14),
            new THREE.Vector3(2, 0, 16),
            new THREE.Vector3(18, 0, -2),
            new THREE.Vector3(26, 0, -24),
            new THREE.Vector3(48, 0, -40),
            new THREE.Vector3(68, 0, -56),
            new THREE.Vector3(82, 0, -72)
        ];

        // Assign progressive elevation along pit terraces
        rawPoints.forEach((pt, idx) => {
            const t = idx / (rawPoints.length - 1);
            pt.y = -11.5 + t * 24.5;
        });

        roadCurve = new THREE.CatmullRomCurve3(rawPoints, false, 'catmullrom', 0.45);
        return roadCurve;
    }

    // Pre-sample road points for fast terrain blending
    let roadSamples = [];
    function sampleRoadPoints() {
        if (!roadCurve) buildRoadSpline();
        roadSamples = [];
        const steps = 140;
        for (let i = 0; i <= steps; i++) {
            roadSamples.push(roadCurve.getPointAt(i / steps));
        }
    }

    function smoothstep(edge0, edge1, x) {
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }

    function getTerrainHeight(x, z) {
        // Open-cast pit bowl centered around (-22, 18)
        const dx = (x + 22) * 0.92;
        const dz = (z - 18) * 1.12;
        const r = Math.sqrt(dx * dx + dz * dz);

        // Stepped terraced pit elevation
        const normR = Math.min(1.25, r / 92);
        const continuousH = -13.5 + normR * 28.0;
        const benchStep = 4.2;
        const stepIdx = Math.floor((continuousH + 15) / benchStep);
        const frac = ((continuousH + 15) % benchStep) / benchStep;
        // Flat bench shelf + steeper bench face
        const terracedH = -15 + stepIdx * benchStep + smoothstep(0.68, 0.96, frac) * benchStep;

        // Subtle natural rock undulation
        const noise = Math.sin(x * 0.08) * Math.cos(z * 0.07) * 0.8 + Math.sin((x + z) * 0.19) * 0.35;
        let h = terracedH + noise;

        // Carve smooth graded haul road along spline
        let minDistSq = Infinity;
        let closestY = h;
        for (let i = 0; i < roadSamples.length; i++) {
            const s = roadSamples[i];
            const dSq = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
            if (dSq < minDistSq) {
                minDistSq = dSq;
                closestY = s.y;
            }
        }

        const dist = Math.sqrt(minDistSq);
        const roadHalfWidth = 5.2;
        const blendWidth = 11.5;
        if (dist < blendWidth) {
            const blend = smoothstep(roadHalfWidth, blendWidth, dist);
            h = closestY * (1 - blend) + h * blend;
            // Small safety berm on the outer shoulder
            if (dist > roadHalfWidth + 0.6 && dist < roadHalfWidth + 2.4) {
                h += 0.65 * Math.sin(((dist - (roadHalfWidth + 0.6)) / 1.8) * Math.PI);
            }
        }
        return h;
    }

    // ============================================================
    // SATELLITE MAP TEXTURE (PROCEDURAL BASE + ESRI LIVE TILES)
    // ============================================================
    function latLngToTile(lat, lng, zoom) {
        const n = Math.pow(2, zoom);
        const x = Math.floor(((lng + 180) / 360) * n);
        const latRad = (lat * Math.PI) / 180;
        const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
        return { x, y, zoom };
    }

    function paintProceduralSatelliteBase(ctx, size) {
        // Rich aerial open-cast iron ore satellite ground base
        ctx.fillStyle = '#3c3128';
        ctx.fillRect(0, 0, size, size);

        // Surrounding forest/scrub ridge around pit outer perimeter
        const outerGrad = ctx.createRadialGradient(size * 0.42, size * 0.57, size * 0.22, size * 0.45, size * 0.55, size * 0.65);
        outerGrad.addColorStop(0, '#5a3626');   // deep iron ore pit core
        outerGrad.addColorStop(0.45, '#73442e'); // terracotta benches
        outerGrad.addColorStop(0.72, '#5e503f'); // rocky overburden
        outerGrad.addColorStop(0.9, '#2e3e28');  // outer mine forest scrub
        outerGrad.addColorStop(1, '#23321f');
        ctx.fillStyle = outerGrad;
        ctx.fillRect(0, 0, size, size);

        // Bench contour rings & rock striations
        for (let b = 1; b <= 7; b++) {
            const rx = size * (0.11 + b * 0.055);
            const ry = size * (0.09 + b * 0.048);
            ctx.beginPath();
            ctx.ellipse(size * 0.41, size * 0.57, rx, ry, -0.15, 0, Math.PI * 2);
            ctx.strokeStyle = b % 2 === 0 ? 'rgba(30, 18, 12, 0.45)' : 'rgba(195, 138, 96, 0.25)';
            ctx.lineWidth = 6;
            ctx.stroke();
        }

        // Subtle organic aerial noise speckles
        for (let i = 0; i < 4200; i++) {
            const px = Math.random() * size;
            const py = Math.random() * size;
            const d = Math.hypot(px - size * 0.42, py - size * 0.57);
            const isForest = d > size * 0.41;
            ctx.fillStyle = isForest
                ? (Math.random() > 0.5 ? 'rgba(34, 58, 28, 0.35)' : 'rgba(65, 88, 42, 0.3)')
                : (Math.random() > 0.5 ? 'rgba(176, 112, 74, 0.22)' : 'rgba(40, 26, 18, 0.25)');
            const s = 2 + Math.random() * 6;
            ctx.fillRect(px, py, s, s);
        }

        // Draw crushed grey gravel haul road on satellite texture
        drawRoadOverlayOnCanvas(ctx, size, 0.95);
    }

    function drawRoadOverlayOnCanvas(ctx, size, roadAlpha) {
        if (!roadCurve) return;
        const pts = roadCurve.getPoints(120);
        const toCanvas = (v) => ({
            x: ((v.x + TERRAIN_SIZE / 2) / TERRAIN_SIZE) * size,
            y: ((v.z + TERRAIN_SIZE / 2) / TERRAIN_SIZE) * size
        });

        // Road gravel shoulder
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, idx) => {
            const c = toCanvas(p);
            if (idx === 0) ctx.moveTo(c.x, c.y);
            else ctx.lineTo(c.x, c.y);
        });
        ctx.strokeStyle = `rgba(92, 88, 82, ${roadAlpha})`;
        ctx.lineWidth = (10.5 / TERRAIN_SIZE) * size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Inner compacted tire track
        ctx.strokeStyle = `rgba(128, 122, 114, ${roadAlpha * 0.85})`;
        ctx.lineWidth = (7.2 / TERRAIN_SIZE) * size;
        ctx.stroke();

        // Subtle safety center guideline
        ctx.setLineDash([12, 14]);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
    }

    function loadRealSatelliteTiles(canvas, ctx, tex) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            updateSatStatus('OFFLINE SATELLITE TERRAIN');
            return;
        }

        const size = canvas.width;
        const centerTile = latLngToTile(MINE_CENTER.lat, MINE_CENTER.lng, MINE_CENTER.zoom);
        const grid = 3; // 3x3 tiles
        const tilePx = size / grid;
        let loadedCount = 0;
        let failedCount = 0;
        const total = grid * grid;

        const satCanvas = document.createElement('canvas');
        satCanvas.width = size;
        satCanvas.height = size;
        const satCtx = satCanvas.getContext('2d');

        for (let dy = 0; dy < grid; dy++) {
            for (let dx = 0; dx < grid; dx++) {
                const tx = centerTile.x + (dx - 1);
                const ty = centerTile.y + (dy - 1);
                const img = new Image();
                img.crossOrigin = 'anonymous';
                const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${centerTile.zoom}/${ty}/${tx}`;

                img.onload = () => {
                    satCtx.drawImage(img, dx * tilePx, dy * tilePx, tilePx, tilePx);
                    loadedCount++;
                    if (loadedCount + failedCount === total && loadedCount >= 5) {
                        satelliteLoaded = true;
                        // Blend real satellite photo with subtle haul road clarity
                        ctx.drawImage(satCanvas, 0, 0, size, size);
                        // Slight contrast / darkening for industrial tactical clarity
                        ctx.fillStyle = 'rgba(8, 12, 20, 0.12)';
                        ctx.fillRect(0, 0, size, size);
                        drawRoadOverlayOnCanvas(ctx, size, 0.48);
                        tex.needsUpdate = true;
                        updateSatStatus('LIVE SATELLITE MAP (ESRI Z16)');
                    }
                };

                img.onerror = () => {
                    failedCount++;
                    if (loadedCount + failedCount === total && loadedCount === 0) {
                        updateSatStatus('OFFLINE SATELLITE TERRAIN');
                    }
                };

                img.src = url;
            }
        }
    }

    function updateSatStatus(text) {
        if (onStatusChangeCallback) {
            onStatusChangeCallback({ satelliteStatus: text, satelliteLoaded });
        }
    }

    // ============================================================
    // BUILD 3D REALISTIC MINING HAUL TRUCK
    // ============================================================
    function createSpriteLabel(text, bgColor, borderColor) {
        const canvas = document.createElement('canvas');
        canvas.width = 420;
        canvas.height = 96;
        const ctx = canvas.getContext('2d');

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = bgColor || 'rgba(6, 11, 22, 0.88)';
        roundRect(ctx, 8, 10, canvas.width - 16, canvas.height - 20, 16);
        ctx.fill();

        ctx.lineWidth = 4;
        ctx.strokeStyle = borderColor || '#f59e0b';
        ctx.stroke();

        ctx.font = 'bold 34px "JetBrains Mono", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

        const tex = new THREE.CanvasTexture(canvas);
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(14.5, 3.3, 1);
        sprite.position.set(0, 6.8, 0);
        return { sprite, canvas, ctx, tex };
    }

    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function createMiningTruckMesh(cfg) {
        const group = new THREE.Group();
        group.userData.truckId = cfg.id;
        const wheels = [];

        const bodyColor = cfg.color || 0xf59e0b;
        const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.55 });
        const chassisMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.75, metalness: 0.4 });
        const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.25 });
        const rubberMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9, metalness: 0.05 });
        const hubMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.4, metalness: 0.5 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.8, transparent: true, opacity: 0.78 });

        // 1. Main Chassis Frame
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.85, 6.8), chassisMat);
        chassis.position.set(0, 1.35, 0);
        chassis.castShadow = true;
        chassis.receiveShadow = true;
        group.add(chassis);

        // Front heavy bumper + radiator grille (+Z is forward!)
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.8, 0.7), darkMetal);
        bumper.position.set(0, 1.3, 3.55);
        bumper.castShadow = true;
        group.add(bumper);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.4, 2.0), bodyMat);
        hood.position.set(0, 2.2, 2.35);
        hood.castShadow = true;
        group.add(hood);

        const grille = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.1, 0.15), darkMetal);
        grille.position.set(0, 2.2, 3.36);
        group.add(grille);

        // 2. Massive Off-Road Mining Wheels (Front single, Rear wide dual)
        const wheelPositions = [
            { x: -1.95, y: 1.15, z: 2.05, w: 0.95 },
            { x:  1.95, y: 1.15, z: 2.05, w: 0.95 },
            { x: -2.05, y: 1.15, z: -1.85, w: 1.35 },
            { x:  2.05, y: 1.15, z: -1.85, w: 1.35 }
        ];
        wheelPositions.forEach((wp) => {
            const wGroup = new THREE.Group();
            wGroup.position.set(wp.x, wp.y, wp.z);

            const tireGeo = new THREE.CylinderGeometry(1.15, 1.15, wp.w, 18);
            tireGeo.rotateZ(Math.PI / 2);
            const tire = new THREE.Mesh(tireGeo, rubberMat);
            tire.castShadow = true;
            wGroup.add(tire);

            const hubGeo = new THREE.CylinderGeometry(0.62, 0.62, wp.w + 0.08, 12);
            hubGeo.rotateZ(Math.PI / 2);
            const hub = new THREE.Mesh(hubGeo, hubMat);
            wGroup.add(hub);

            wheels.push(wGroup);
            group.add(wGroup);
        });

        // 3. Elevated Operator Cab (left-offset like CAT 797F / Komatsu 930E)
        const cab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 1.8), bodyMat);
        cab.position.set(-0.85, 3.55, 2.0);
        cab.castShadow = true;
        group.add(cab);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 0.12), glassMat);
        windshield.position.set(-0.85, 3.65, 2.91);
        group.add(windshield);

        // Safety deck & handrails
        const deck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 1.5), darkMetal);
        deck.position.set(0, 2.92, 2.15);
        group.add(deck);

        // Dual exhaust stacks
        [-1.35, 1.35].forEach((ex) => {
            const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.5, 8), darkMetal);
            stack.position.set(ex, 3.6, 1.1);
            group.add(stack);
        });

        // 4. Giant Ribbed Dump Bed + Canopy Shield
        const bed = new THREE.Mesh(new THREE.BoxGeometry(4.15, 1.9, 4.4), bodyMat);
        bed.position.set(0, 2.75, -1.25);
        bed.castShadow = true;
        bed.receiveShadow = true;
        group.add(bed);

        // Canopy shield extending over cab
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.28, 2.1), bodyMat);
        canopy.position.set(0, 4.48, 1.8);
        canopy.castShadow = true;
        group.add(canopy);

        // Side ribs on dump bed
        for (let r = -1; r <= 1; r++) {
            const rib = new THREE.Mesh(new THREE.BoxGeometry(4.32, 1.7, 0.25), darkMetal);
            rib.position.set(0, 2.75, -1.25 + r * 1.35);
            group.add(rib);
        }

        // Iron ore cargo mound if loaded
        if (cfg.loaded) {
            const oreMat = new THREE.MeshStandardMaterial({ color: 0x5c2d1f, roughness: 0.95 });
            const ore = new THREE.Mesh(new THREE.DodecahedronGeometry(1.7, 1), oreMat);
            ore.scale.set(1.05, 0.52, 1.2);
            ore.position.set(0, 3.72, -1.25);
            group.add(ore);
        }

        // 5. DEEPFOG Hardware Nodes & Safety Lights
        // Roof ESP32 + GPS + IMU unit box
        const espBox = new THREE.Mesh(
            new THREE.BoxGeometry(0.8, 0.28, 0.8),
            new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0369a1, emissiveIntensity: 0.45 })
        );
        espBox.position.set(0.85, 4.72, 1.85);
        group.add(espBox);

        // Roof Strobe Beacon
        const beaconMat = new THREE.MeshBasicMaterial({ color: cfg.risk === 'HIGH' ? 0xef4444 : 0x10b981 });
        const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.38, 10), beaconMat);
        beacon.position.set(-0.85, 4.8, 2.0);
        group.add(beacon);

        // Front Ultrasonic / Radar Sensor Pod
        const sensorPod = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 0.28, 0.24),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        );
        sensorPod.position.set(0, 1.55, 3.92);
        group.add(sensorPod);

        // Translucent forward radar fan cone on ground
        const coneGeo = new THREE.ConeGeometry(4.2, 11.5, 16, 1, true);
        coneGeo.rotateX(-Math.PI / 2);
        const coneMat = new THREE.MeshBasicMaterial({
            color: cfg.risk === 'HIGH' ? 0xef4444 : 0x10b981,
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
            depthWrite: false
        });
        const radarCone = new THREE.Mesh(coneGeo, coneMat);
        radarCone.position.set(0, 0.85, 9.5);
        group.add(radarCone);

        // Twin LED Headlight Beams
        const beamMat = new THREE.MeshBasicMaterial({
            color: 0xfef08a,
            transparent: true,
            opacity: 0.12,
            side: THREE.DoubleSide,
            depthWrite: false
        });
        [-1.1, 1.1].forEach((hx) => {
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
            lamp.position.set(hx, 1.7, 3.55);
            group.add(lamp);

            const beamGeo = new THREE.ConeGeometry(2.1, 13, 12, 1, true);
            beamGeo.rotateX(-Math.PI / 2);
            const beam = new THREE.Mesh(beamGeo, beamMat);
            beam.position.set(hx, 1.2, 9.8);
            group.add(beam);
        });

        // Rear Tail / Brake Lights
        const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
        [-1.4, 1.4].forEach((tx) => {
            const tail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.15), tailMat);
            tail.position.set(tx, 1.55, -3.46);
            group.add(tail);
        });

        // Floating 3D Status Label Sprite
        const labelObj = createSpriteLabel(`${cfg.id} • ${cfg.speed} km/h`, 'rgba(6, 11, 22, 0.9)', cfg.risk === 'HIGH' ? '#ef4444' : '#10b981');
        group.add(labelObj.sprite);

        group.userData = {
            truckId: cfg.id,
            wheels,
            beacon,
            beaconMat,
            radarCone,
            coneMat,
            tailMat,
            labelObj,
            lastLabelText: ''
        };

        return group;
    }

    function updateTruckLabel(mesh, truck) {
        const u = mesh.userData;
        if (!u || !u.labelObj) return;
        const txt = `${truck.id} • ${Math.round(truck.speed)} km/h • ${truck.risk}`;
        if (u.lastLabelText === txt) return;
        u.lastLabelText = txt;

        const { canvas, ctx, tex } = u.labelObj;
        const border = truck.risk === 'HIGH' ? '#ef4444' : truck.risk === 'MEDIUM' ? '#f59e0b' : '#10b981';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = truck.risk === 'HIGH' ? 'rgba(42, 10, 14, 0.94)' : 'rgba(6, 11, 22, 0.90)';
        roundRect(ctx, 8, 10, canvas.width - 16, canvas.height - 20, 16);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = border;
        ctx.stroke();

        ctx.font = 'bold 31px "JetBrains Mono", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, canvas.width / 2, canvas.height / 2 + 1);
        tex.needsUpdate = true;
    }

    // ============================================================
    // MINE LANDMARKS: SHOVEL, CRUSHER, FOG, ROCK SPILL, V2V
    // ============================================================
    function buildMineLandmarks() {
        // 1. Bench #4 Mining Excavator / Shovel near start of road
        const shovelPos = roadCurve.getPointAt(0.06);
        const shovelGroup = new THREE.Group();
        shovelGroup.position.set(shovelPos.x - 9, getTerrainHeight(shovelPos.x - 9, shovelPos.z + 4), shovelPos.z + 4);
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 });
        const shovelYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });

        const tracks = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.2, 7.0), steelMat);
        tracks.position.y = 0.6;
        tracks.castShadow = true;
        shovelGroup.add(tracks);

        const house = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.8, 5.4), shovelYellow);
        house.position.y = 2.6;
        house.castShadow = true;
        shovelGroup.add(house);

        const boom = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.2, 0.9), shovelYellow);
        boom.position.set(0, 5.2, 3.2);
        boom.rotation.x = 0.65;
        boom.castShadow = true;
        shovelGroup.add(boom);

        const bucket = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.8, 2.0), steelMat);
        bucket.position.set(0, 2.4, 6.2);
        shovelGroup.add(bucket);

        const shovelLbl = createSpriteLabel('BENCH #4 SHOVEL', 'rgba(6, 11, 22, 0.85)', '#38bdf8');
        shovelLbl.sprite.position.set(0, 9.2, 0);
        shovelLbl.sprite.scale.set(13, 3, 1);
        shovelGroup.add(shovelLbl.sprite);
        scene.add(shovelGroup);

        // 2. Primary Crusher Hopper at upper rim terminal
        const crusherPos = roadCurve.getPointAt(0.95);
        const crusherGroup = new THREE.Group();
        crusherGroup.position.set(crusherPos.x + 6, getTerrainHeight(crusherPos.x + 6, crusherPos.z - 5), crusherPos.z - 5);

        const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
        const hopperBase = new THREE.Mesh(new THREE.BoxGeometry(11, 6, 11), concreteMat);
        hopperBase.position.y = 3;
        hopperBase.castShadow = true;
        crusherGroup.add(hopperBase);

        const hopperTop = new THREE.Mesh(new THREE.BoxGeometry(9.5, 3.2, 9.5), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }));
        hopperTop.position.y = 7.4;
        hopperTop.castShadow = true;
        crusherGroup.add(hopperTop);

        const crusherLbl = createSpriteLabel('PRIMARY CRUSHER', 'rgba(6, 11, 22, 0.88)', '#f59e0b');
        crusherLbl.sprite.position.set(0, 12.2, 0);
        crusherLbl.sprite.scale.set(14, 3.1, 1);
        crusherGroup.add(crusherLbl.sprite);
        scene.add(crusherGroup);

        // 3. Roadside Safety Reflector Posts along S-Curve
        const postGeo = new THREE.CylinderGeometry(0.14, 0.14, 1.3, 6);
        const postMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
        for (let i = 0; i <= 24; i++) {
            const t = i / 24;
            const pt = roadCurve.getPointAt(t);
            const tan = roadCurve.getTangentAt(t);
            const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
            const p = pt.clone().addScaledVector(right, 5.2);
            const post = new THREE.Mesh(postGeo, postMat);
            post.position.set(p.x, getTerrainHeight(p.x, p.z) + 0.65, p.z);
            scene.add(post);
        }

        // 4. Dense Fog Bank over Sector 2 Switchback (t ~ 0.45 - 0.60)
        fogGroup = new THREE.Group();
        const fogCenter = roadCurve.getPointAt(0.5);
        fogGroup.position.set(fogCenter.x, fogCenter.y + 3.0, fogCenter.z);

        const fogTexCanvas = document.createElement('canvas');
        fogTexCanvas.width = 128;
        fogTexCanvas.height = 128;
        const fCtx = fogTexCanvas.getContext('2d');
        const fg = fCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
        fg.addColorStop(0, 'rgba(203, 213, 225, 0.45)');
        fg.addColorStop(0.5, 'rgba(148, 163, 184, 0.22)');
        fg.addColorStop(1, 'rgba(148, 163, 184, 0)');
        fCtx.fillStyle = fg;
        fCtx.fillRect(0, 0, 128, 128);
        const fogTex = new THREE.CanvasTexture(fogTexCanvas);

        for (let i = 0; i < 16; i++) {
            const mat = new THREE.SpriteMaterial({ map: fogTex, transparent: true, opacity: 0.55, depthWrite: false });
            const sp = new THREE.Sprite(mat);
            const angle = (i / 16) * Math.PI * 2;
            const dist = 4 + (i % 4) * 7.5;
            sp.position.set(Math.cos(angle) * dist, (Math.random() - 0.3) * 3.5, Math.sin(angle) * dist);
            const sc = 18 + Math.random() * 14;
            sp.scale.set(sc, sc * 0.55, 1);
            sp.userData = { baseX: sp.position.x, baseZ: sp.position.z, phase: i * 0.7 };
            fogSprites.push(sp);
            fogGroup.add(sp);
        }
        const fogLabel = createSpriteLabel('DENSE FOG SECTOR', 'rgba(15, 23, 42, 0.85)', '#94a3b8');
        fogLabel.sprite.position.set(0, 8.5, 0);
        fogLabel.sprite.scale.set(14.5, 3.1, 1);
        fogGroup.add(fogLabel.sprite);
        scene.add(fogGroup);

        // 5. Rock Spill Hazard Group (hidden until toggled)
        rockSpillGroup = new THREE.Group();
        const spillPt = roadCurve.getPointAt(0.58);
        rockSpillGroup.position.set(spillPt.x, getTerrainHeight(spillPt.x, spillPt.z), spillPt.z);

        const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.92 });
        [
            { x: -1.2, y: 0.9, z: 0.4, r: 1.3 },
            { x: 1.4, y: 0.7, z: -0.6, r: 1.1 },
            { x: 0.2, y: 1.1, z: 1.2, r: 1.4 },
            { x: -0.4, y: 0.6, z: -1.3, r: 0.9 }
        ].forEach((b) => {
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(b.r, 0), rockMat);
            rock.position.set(b.x, b.y, b.z);
            rock.rotation.set(b.x, b.z, 0.4);
            rock.castShadow = true;
            rockSpillGroup.add(rock);
        });

        const ringGeo = new THREE.RingGeometry(4.2, 5.2, 24);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }));
        ringMesh.position.y = 0.25;
        rockSpillGroup.add(ringMesh);

        const rockLbl = createSpriteLabel('⚠ ROCK SPILL', 'rgba(69, 10, 10, 0.92)', '#ef4444');
        rockLbl.sprite.position.set(0, 5.2, 0);
        rockLbl.sprite.scale.set(12, 2.8, 1);
        rockSpillGroup.add(rockLbl.sprite);

        rockSpillGroup.visible = rockSpillEnabled;
        scene.add(rockSpillGroup);

        // 6. V2V Link Group
        v2vGroup = new THREE.Group();
        scene.add(v2vGroup);
    }

    // ============================================================
    // CAMERA PRESETS & VISUAL MODES
    // ============================================================
    function applyVisualMode(mode) {
        visualMode = mode || 'IR';
        if (!scene) return;

        const fogDensity = fogEnabled ? 0.0052 : 0.0014;
        if (visualMode === 'NORMAL') {
            scene.background = new THREE.Color(0x16253b);
            scene.fog = new THREE.FogExp2(0x475569, fogEnabled ? 0.0046 : 0.0011);
            ambientLight.intensity = 0.95;
            sunLight.intensity = 1.45;
            sunLight.color.setHex(0xfff7ed);
        } else if (visualMode === 'THERMAL') {
            scene.background = new THREE.Color(0x14041c);
            scene.fog = new THREE.FogExp2(0x2d0a3d, fogDensity);
            ambientLight.intensity = 0.65;
            sunLight.intensity = 1.05;
            sunLight.color.setHex(0xf43f5e);
        } else if (visualMode === 'MESH') {
            scene.background = new THREE.Color(0x04121f);
            scene.fog = new THREE.FogExp2(0x082238, fogDensity * 0.85);
            ambientLight.intensity = 0.7;
            sunLight.intensity = 1.1;
            sunLight.color.setHex(0x38bdf8);
        } else {
            // Night Operations (IR Mode)
            scene.background = new THREE.Color(0x060d18);
            scene.fog = new THREE.FogExp2(0x0d1b2a, fogDensity);
            ambientLight.intensity = 0.72;
            sunLight.intensity = 1.15;
            sunLight.color.setHex(0xd1fae5);
        }
    }

    function setCameraMode(mode) {
        cameraMode = mode;
        if (!camera || !controls) return;

        if (mode === 'orbit') {
            controls.enabled = true;
            camera.position.set(18, 62, 102);
            controls.target.set(-4, 0, 8);
            controls.update();
        } else if (mode === 'top') {
            controls.enabled = true;
            camera.position.set(0, 155, 6);
            controls.target.set(0, 0, 0);
            controls.update();
        } else if (mode === 'follow') {
            controls.enabled = true;
        } else if (mode === 'cab') {
            controls.enabled = false;
        }
        if (onStatusChangeCallback) {
            onStatusChangeCallback({ cameraMode });
        }
    }

    function zoomBy(factor) {
        if (!camera || !controls) return;
        const dir = camera.position.clone().sub(controls.target);
        const len = Math.max(14, Math.min(210, dir.length() * factor));
        dir.setLength(len);
        camera.position.copy(controls.target).add(dir);
        controls.update();
    }

    // ============================================================
    // INITIALIZATION & RENDER LOOP
    // ============================================================
    function init(containerEl, options = {}) {
        container = containerEl;
        if (!container || typeof THREE === 'undefined') {
            return false;
        }
        if (isInitialized) return true;

        onTruckSelectCallback = options.onSelectTruck || null;
        onStatusChangeCallback = options.onStatusChange || null;
        if (options.selectedTruckId) selectedTruckId = options.selectedTruckId;

        const w = container.clientWidth || 640;
        const h = container.clientHeight || 420;

        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x060d18);

        camera = new THREE.PerspectiveCamera(48, w / h, 0.5, 550);
        camera.position.set(18, 62, 102);

        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        } catch (err) {
            console.warn('[DEEPFOG 3D] WebGL unavailable:', err);
            return false;
        }

        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.domElement.className = 'mine-3d-canvas';
        renderer.domElement.style.display = 'block';
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        container.appendChild(renderer.domElement);

        if (typeof THREE.OrbitControls !== 'undefined') {
            controls = new THREE.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.08;
            controls.maxPolarAngle = Math.PI * 0.46;
            controls.minDistance = 16;
            controls.maxDistance = 210;
            controls.target.set(-4, 0, 8);
            controls.update();
        }

        // Lighting
        hemiLight = new THREE.HemisphereLight(0xbfe3ff, 0x3b2a1e, 0.75);
        scene.add(hemiLight);

        ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
        scene.add(ambientLight);

        sunLight = new THREE.DirectionalLight(0xd1fae5, 1.15);
        sunLight.position.set(85, 115, 65);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = 1024;
        sunLight.shadow.mapSize.height = 1024;
        sunLight.shadow.camera.near = 20;
        sunLight.shadow.camera.far = 300;
        const d = 120;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        scene.add(sunLight);

        // Build spline & terrain
        buildRoadSpline();
        sampleRoadPoints();

        const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
        terrainGeo.rotateX(-Math.PI / 2);
        const pos = terrainGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const vx = pos.getX(i);
            const vz = pos.getZ(i);
            pos.setY(i, getTerrainHeight(vx, vz));
        }
        terrainGeo.computeVertexNormals();

        // Satellite Texture
        const satCanvas = document.createElement('canvas');
        satCanvas.width = 1024;
        satCanvas.height = 1024;
        const satCtx = satCanvas.getContext('2d');
        paintProceduralSatelliteBase(satCtx, 1024);

        terrainTexture = new THREE.CanvasTexture(satCanvas);
        terrainTexture.anisotropy = 4;
        const terrainMat = new THREE.MeshStandardMaterial({
            map: terrainTexture,
            roughness: 0.92,
            metalness: 0.05
        });

        terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
        terrainMesh.receiveShadow = true;
        scene.add(terrainMesh);

        // Load real Esri World Imagery satellite tiles on top
        loadRealSatelliteTiles(satCanvas, satCtx, terrainTexture);

        // Selection ring
        const selGeo = new THREE.RingGeometry(4.4, 5.4, 32);
        selGeo.rotateX(-Math.PI / 2);
        selectionRing = new THREE.Mesh(
            selGeo,
            new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
        );
        scene.add(selectionRing);

        // Build mine landmarks
        buildMineLandmarks();

        // Create 3D Truck Fleet
        const defaults = [
            { id: 'DF-01', color: 0xf59e0b, loaded: true, speed: 34, risk: 'LOW', progress: 0.80 },
            { id: 'DF-02', color: 0xea580c, loaded: false, speed: 44, risk: 'HIGH', progress: 0.50 },
            { id: 'DF-03', color: 0x0ea5e9, loaded: true, speed: 10, risk: 'LOW', progress: 0.16 }
        ];
        defaults.forEach((cfg) => {
            const mesh = createMiningTruckMesh(cfg);
            truckMeshes[cfg.id] = mesh;
            truckStateCache[cfg.id] = { ...cfg, dir: 1 };
            scene.add(mesh);
        });

        // Click to select truck in 3D view
        renderer.domElement.addEventListener('pointerdown', (e) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        });
        renderer.domElement.addEventListener('pointerup', (e) => {
            if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointer, camera);
            const hits = raycaster.intersectObjects(Object.values(truckMeshes), true);
            if (hits.length > 0) {
                let obj = hits[0].object;
                while (obj && !obj.userData.truckId) obj = obj.parent;
                if (obj && obj.userData.truckId && onTruckSelectCallback) {
                    onTruckSelectCallback(obj.userData.truckId);
                }
            }
        });

        // Observe container size
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => resize());
            resizeObserver.observe(container);
        }
        window.addEventListener('resize', resize);

        applyVisualMode(visualMode);
        isInitialized = true;
        animate();
        return true;
    }

    function resize() {
        if (!container || !renderer || !camera) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
    }

    function updateV2VArcs(time) {
        if (!v2vGroup) return;
        // Rebuild lightweight lines between DF-01, DF-02, DF-03
        while (v2vGroup.children.length > 0) {
            const child = v2vGroup.children[0];
            v2vGroup.remove(child);
            if (child.geometry) child.geometry.dispose();
            if (child.material) child.material.dispose();
        }

        const ids = Object.keys(truckMeshes);
        for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
                const a = truckMeshes[ids[i]].position;
                const b = truckMeshes[ids[j]].position;
                if (a.distanceTo(b) > 130) continue;

                const mid = a.clone().add(b).multiplyScalar(0.5);
                mid.y += 12;
                const curve = new THREE.QuadraticBezierCurve3(
                    new THREE.Vector3(a.x, a.y + 4.5, a.z),
                    mid,
                    new THREE.Vector3(b.x, b.y + 4.5, b.z)
                );
                const pts = curve.getPoints(20);
                const geo = new THREE.BufferGeometry().setFromPoints(pts);
                const mat = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45 });
                v2vGroup.add(new THREE.Line(geo, mat));

                // Traveling packet sphere
                const p = curve.getPointAt((time * 0.6 + i * 0.3) % 1);
                const dot = new THREE.Mesh(
                    new THREE.SphereGeometry(0.6, 8, 8),
                    new THREE.MeshBasicMaterial({ color: 0x34d399 })
                );
                dot.position.copy(p);
                v2vGroup.add(dot);
            }
        }
    }

    let clockSec = 0;
    let v2vRefreshCounter = 0;

    function animate() {
        animFrameId = requestAnimationFrame(animate);
        if (!isActive || !renderer || !scene || !camera) return;

        if (!paused) {
            clockSec += 0.016 * simMultiplier;
        }

        // Update each truck along road spline
        Object.keys(truckMeshes).forEach((id) => {
            const mesh = truckMeshes[id];
            const st = truckStateCache[id];
            if (!mesh || !st || !roadCurve) return;

            const t = Math.max(0.03, Math.min(0.97, st.progress ?? 0.5));
            const pos = roadCurve.getPointAt(t);
            const tan = roadCurve.getTangentAt(t).normalize();
            const dir = st.dir || 1;
            const forward = tan.clone().multiplyScalar(dir);

            // Offset left/right lane slightly so trucks pass cleanly
            const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
            const laneOffset = id === 'DF-01' ? 1.8 : id === 'DF-02' ? -1.8 : 0;
            const worldX = pos.x + right.x * laneOffset;
            const worldZ = pos.z + right.z * laneOffset;
            const groundY = getTerrainHeight(worldX, worldZ);

            mesh.position.set(worldX, groundY, worldZ);

            // Align truck forward with haul road tangent & slope
            const lookTarget = mesh.position.clone().add(forward);
            mesh.lookAt(lookTarget);

            // Spin wheels proportional to speed
            const wheelStep = paused ? 0 : (st.speed || 0) * 0.004 * simMultiplier;
            mesh.userData.wheels.forEach((w) => {
                w.rotation.x += wheelStep;
            });

            // Beacon flash
            const isHigh = st.risk === 'HIGH';
            const pulse = Math.sin(clockSec * (isHigh ? 14 : 4)) > 0;
            mesh.userData.beaconMat.color.setHex(
                isHigh ? (pulse ? 0xff2222 : 0x7f1d1d) : st.risk === 'MEDIUM' ? (pulse ? 0xf59e0b : 0x78350f) : 0x10b981
            );
            mesh.userData.coneMat.color.setHex(isHigh ? 0xef4444 : 0x10b981);
            mesh.userData.coneMat.opacity = isHigh ? (pulse ? 0.30 : 0.14) : 0.14;
            mesh.userData.tailMat.color.setHex(st.speed < 20 || isHigh ? 0xff2222 : 0x991b1b);

            updateTruckLabel(mesh, st);
        });

        // Selection ring under active truck
        const activeMesh = truckMeshes[selectedTruckId];
        if (selectionRing && activeMesh) {
            selectionRing.position.set(activeMesh.position.x, activeMesh.position.y + 0.35, activeMesh.position.z);
            const s = 1 + Math.sin(clockSec * 5) * 0.08;
            selectionRing.scale.set(s, s, 1);
        }

        // Fog drift animation
        if (fogGroup) {
            fogGroup.visible = fogEnabled;
            if (fogEnabled) {
                fogSprites.forEach((sp) => {
                    const u = sp.userData;
                    sp.position.x = u.baseX + Math.sin(clockSec * 0.4 + u.phase) * 3.5;
                    sp.position.z = u.baseZ + Math.cos(clockSec * 0.3 + u.phase) * 2.5;
                });
            }
        }

        // Rock spill pulse
        if (rockSpillGroup) {
            rockSpillGroup.visible = rockSpillEnabled;
        }

        // Refresh V2V arcs every 3 frames
        v2vRefreshCounter++;
        if (v2vRefreshCounter % 2 === 0) {
            updateV2VArcs(clockSec);
        }

        // Camera Mode Updates
        if (activeMesh) {
            if (cameraMode === 'follow') {
                const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(activeMesh.quaternion);
                const desiredPos = activeMesh.position.clone()
                    .addScaledVector(fwd, -19)
                    .add(new THREE.Vector3(0, 11.5, 0));
                camera.position.lerp(desiredPos, 0.08);
                if (controls) {
                    controls.target.lerp(activeMesh.position.clone().add(new THREE.Vector3(0, 2.5, 0)), 0.12);
                    controls.update();
                } else {
                    camera.lookAt(activeMesh.position);
                }
            } else if (cameraMode === 'cab') {
                const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(activeMesh.quaternion);
                const cabPos = activeMesh.position.clone()
                    .addScaledVector(fwd, 3.2)
                    .add(new THREE.Vector3(0, 4.2, 0));
                const lookAtPt = cabPos.clone().addScaledVector(fwd, 25).add(new THREE.Vector3(0, -1.6, 0));
                camera.position.lerp(cabPos, 0.18);
                camera.lookAt(lookAtPt);
            } else if (controls) {
                controls.update();
            }
        }

        renderer.render(scene, camera);
    }

    // ============================================================
    // PUBLIC API
    // ============================================================
    return {
        init,
        resize,
        setActive(val) {
            isActive = !!val;
            if (isActive) resize();
        },
        updateFleet(fleetObj, selId) {
            if (selId) selectedTruckId = selId;
            Object.keys(fleetObj).forEach((id) => {
                const f = fleetObj[id];
                truckStateCache[id] = {
                    ...(truckStateCache[id] || {}),
                    id: f.id,
                    speed: f.speed,
                    risk: f.risk,
                    progress: f.progress,
                    dir: f.dir || 1
                };
            });
        },
        setFog(val) {
            fogEnabled = !!val;
            applyVisualMode(visualMode);
        },
        setRockSpill(val) {
            rockSpillEnabled = !!val;
        },
        setPaused(val) {
            paused = !!val;
        },
        setMultiplier(m) {
            simMultiplier = m || 1;
        },
        setVisualMode(mode) {
            applyVisualMode(mode);
        },
        setCameraMode,
        getCameraMode() { return cameraMode; },
        zoomIn() { zoomBy(0.8); },
        zoomOut() { zoomBy(1.25); },
        isSatelliteLoaded() { return satelliteLoaded; }
    };
})();
