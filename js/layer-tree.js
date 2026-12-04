async function buildLayerTree(map) {

const mapTracks = await loadMapTracks();
    const defaultLineStyles = {
        planned: { color: '#0200b8', weight: 3, opacity: 0.8 },
        completed: { color: '#ff0000', weight: 3, opacity: 0.9 }
    };
    const storedLineStyles = JSON.parse(localStorage.getItem('turaterkep-line-styles') || '{}');
    const lineStyles = {
        planned: { ...defaultLineStyles.planned, ...storedLineStyles.planned },
        completed: { ...defaultLineStyles.completed, ...storedLineStyles.completed }
    };
    const routeLayers = { planned: [], completed: [] };
    const routeFeatures = [];
    const stampDefinitions = [
        ['KaP', 'Kerüld a Pilist', '#0891b2'],
        ['3F', 'Három forrás útja a Pilisben', '#e67e22'], ['PV', 'Pilis Vándorlás', '#8e44ad'],
        ['PCSP', 'Pilisi CsupaPiros', '#d7191c'], ['PK', 'Pilisi Kilátások', '#f39c12'],
        ['VP', 'Visegrádi Pirosút', '#d7191c'], ['JKVH', 'Jó kilátások - Visegrádi-hegység', '#159947'],
        ['OBB', 'Öreg Bakony Bakancsosa', '#795548'], ['RFE', 'Rómer Flóris Emlékút', '#159947'],
        ['PMP', 'Pest Megyei Piros', '#d7191c'], ['DBE', 'Dornyai Béla Emlékút', '#d7191c'],
        ['BFK', 'Balaton-felvidéki Kéktúra', '#1665c1'], ['DDP', 'Dél-dunántúli Piros', '#d7191c'],
        ['KDP', 'Közép-dunántúli Piros', '#d7191c'], ['AK', 'Alföldi Kéktúra', '#1665c1'],
        ['RPDDK', 'Rockenbauer Pál Dél-dunántúli Kéktúra', '#1665c1'], ['OKT', 'Országos Kéktúra', '#1665c1']
    ];
    const savedStampStyles = JSON.parse(localStorage.getItem('turaterkep-stamp-styles') || '{}');
    const stampColors = Object.fromEntries(stampDefinitions.map(([code, , color]) => [code, savedStampStyles[code] || color]));
    const stampLayers = {};
    const movementCodes = {
        'Balaton-felvidéki Kéktúra': 'BFK', 'Budai Zöld': 'BZ', 'Dornyai Béla Emlékút': 'DBE',
        'Dél-Dunántúli Piros': 'DDP', 'Gödöllői Kéktúra': 'GK', 'Három forrás útja a Pilisben': '3F',
        'Kerüld a Pilist': 'KaP', 'Közép-Dunántúli Piros': 'KDP', 'Országos Kéktúra': 'OKT',
        'Pest megyei Piros': 'PMP', 'Pilis CsipaPiros': 'PCsP', 'Pilisi vándorlás': 'PV',
        'Rockenbauer Pál Dél-Dunántúli Kéktúra': 'RPDDK', 'Rómer Flóris Emlékút': 'RFE', 'Visegrádi Pirosút': 'VP'
    };
    const movementCodeFor = movement => {
        const normalized = movement.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('hu-HU');
        return Object.entries(movementCodes).find(([name]) => {
            const candidate = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('hu-HU');
            return normalized.startsWith(candidate);
        })?.[1];
    };
    const initialUrl = new URLSearchParams(location.search);
    const urlStatePresent = ['base', 'signs', 'planned', 'completed', 'stamps'].some(key => initialUrl.has(key));
    const baseLayers = {};

    //
    // ALAPTÉRKÉPEK
    //

    const freemap = L.tileLayer(
        'https://outdoor.tiles.freemap.sk/{z}/{x}/{y}',
        {
            attribution: '© Freemap Slovakia'
        }
    );

    const mapy = L.tileLayer(
        'https://api.mapy.com/v1/maptiles/outdoor/256/{z}/{x}/{y}?apikey=eA-cMTDwX8Ik74btJNe-zHrkSIeOsOG5pkOel-VgHZA',
        {
            attribution: '© Mapy.com'
        }
    );

    const mapnik = L.tileLayer(
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 19, attribution: '© OpenStreetMap contributors' }
    );

    const openTopoMap = L.tileLayer(
        'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        { maxZoom: 17, attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)' }
    );

    const satellite = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, attribution: 'Tiles © Esri' }
    );

    const thunderforestApiKey = window.mapConfig?.thunderforestApiKey;
    const thunderforest = thunderforestApiKey
        ? L.tileLayer(
            `https://api.thunderforest.com/outdoors/{z}/{x}/{y}.png?apikey=${thunderforestApiKey}`,
            { maxZoom: 22, attribution: 'Maps © Thunderforest, Data © OpenStreetMap contributors' }
        )
        : null;

    Object.assign(baseLayers, { freemap, mapy, mapnik, openTopoMap, satellite });
    if (thunderforest) baseLayers.thunderforest = thunderforest;
    freemap.addTo(map);
    map.freemapLayer = freemap;

    //
    // TÚRAJELZÉSEK
    //

    const turistautak = L.tileLayer(
        'https://a.tile.openstreetmap.hu/tt/{z}/{x}/{y}.png',
        {
            opacity: 0.8
        }
    );

    const waymarked = L.tileLayer(
        'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png',
        {
            opacity: 0.8
        }
    );

    //
    // EBBE GYŰJTJÜK AZ INDULÁSKOR LÁTSZÓ RÉTEGEKET
    //

    const defaultLayers = [];

    //
    // TERVEZETT TÚRAMOZGALMAK
    //

    const plannedChildren = [];

    const plannedTracks = mapTracks.features.filter(track => track.properties.category === "planned");
    const completedTracks = mapTracks.features.filter(track => track.properties.category === "completed");

    for (const track of plannedTracks) {

        const gpxLayer = L.geoJSON(
            track,
            { style: lineStyles.planned }
        );

        routeLayers.planned.push(gpxLayer);
        routeFeatures.push({ layer: gpxLayer, track });

        plannedChildren.push({
            label: track.properties.filename.replace(".gpx", ""),
            shareCode: Object.entries(movementCodes).find(([name]) => track.properties.filename.startsWith(name))?.[1],
            layer: gpxLayer
        });
    }

    //
    // TELJESÍTETT TÚRÁK
    //

    const completedChildren = [];

    const completedByMovement = completedTracks.reduce(
        (groups, track) => {
            (groups[track.properties.movement] ??= []).push(track);
            return groups;
        },
        {}
    );

    for (const movementName in completedByMovement) {

        const trackNodes = [];

        for (const track of completedByMovement[movementName]) {

            const gpxLayer = L.geoJSON(
                track,
                { style: lineStyles.completed }
            );

            routeLayers.completed.push(gpxLayer);
            routeFeatures.push({ layer: gpxLayer, track });

            // induláskor látszódjon
            defaultLayers.push(gpxLayer);

            trackNodes.push({
                label: track.properties.filename.replace(".gpx", ""),
                layer: gpxLayer
            });
        }

        completedChildren.push({
            label: movementName,
            shareCode: movementCodeFor(movementName),
            shareKey: movementCodeFor(movementName) || movementName,
            selectAllCheckbox: true,
            children: trackNodes
        });
    }

    const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
    const stampFeatures = mapTracks.features.filter(feature => feature.properties.category === 'stamp');
    const stampChildren = stampDefinitions.map(([code, name]) => {
        const features = stampFeatures.filter(feature => feature.properties.movementCode === code);
        const layer = L.geoJSON(features, {
            pointToLayer: (feature, latlng) => L.marker(latlng, {
                icon: L.divIcon({ className: 'stamp-marker-wrap', html: `<span class="stamp-marker" style="--stamp-color:${stampColors[code]}">✣</span>`, iconSize: [25, 25], iconAnchor: [12, 12] })
            }),
            onEachFeature: (feature, marker) => marker.bindPopup(`<strong>${escapeHtml(feature.properties.name || name)}</strong>${feature.properties.description ? `<br>${escapeHtml(feature.properties.description)}` : ''}`)
        });
        stampLayers[code] = layer;
        return { label: name, shareCode: code, layer };
    });

    //
    // TREE CONTROL
    //

    const baseTree = {
        label: 'Alaptérkép',
        children: [
            {
                label: 'Freemap Slovakia',
                layer: freemap
            },
            {
                label: 'Mapy.com Outdoor',
                layer: mapy
            },
            {
                label: 'OpenStreetMap Mapnik',
                layer: mapnik
            },
            {
                label: 'OpenTopoMap',
                layer: openTopoMap
            },
            {
                label: 'Műholdkép (Esri)',
                layer: satellite
            },
            ...(thunderforest ? [{
                label: 'Thunderforest Outdoors',
                layer: thunderforest
            }] : [])
        ]
    };

    const overlayTree = {
        label: 'Rétegek',
        children: [

            {
                label: 'Túrajelzések',
                selectAllCheckbox: true,
                children: [
                    {
                        label: 'Turistautak',
                        layer: turistautak
                    },
                    {
                        label: 'WayMarkedTrails',
                        layer: waymarked
                    }
                ]
            },

            {
                label: 'Tervezett túramozgalmak',
                collapsed: true,
                selectAllCheckbox: true,
                children: plannedChildren
            },

            {
                label: 'Teljesített túrák',
                collapsed: true,
                selectAllCheckbox: true,
                children: completedChildren
            },
            {
                label: 'Bélyegzőhelyek',
                collapsed: true,
                selectAllCheckbox: true,
                children: stampChildren
            }
        ]
    };

    const treeControl = L.control.layers.tree(
        baseTree,
        overlayTree,
        {
            collapsed: false
        }
    );

treeControl.addTo(map);

    const plannedEntries = plannedChildren.filter(node => node.shareCode);
    const completedEntries = completedChildren;
    const allCompletedLayers = completedChildren.flatMap(node => node.children.map(child => child.layer));
    const allPlannedLayers = plannedChildren.map(node => node.layer);
    const stampEntries = stampChildren;
    const signLayers = { turistautak, waymarked };
    const applyUrlState = () => {
        if (initialUrl.has('base')) {
            Object.values(baseLayers).forEach(layer => map.removeLayer(layer));
            const selected = baseLayers[initialUrl.get('base')];
            if (selected) map.addLayer(selected);
        }
        if (initialUrl.has('signs')) {
            Object.values(signLayers).forEach(layer => map.removeLayer(layer));
            const value = initialUrl.get('signs');
            if (value === 'b' || value === 't') map.addLayer(turistautak);
            if (value === 'b' || value === 'w') map.addLayer(waymarked);
        }
        if (initialUrl.has('planned')) {
            allPlannedLayers.forEach(layer => map.removeLayer(layer));
            const codes = new Set(initialUrl.get('planned').split(',').filter(Boolean));
            plannedEntries.filter(node => codes.has(node.shareCode)).forEach(node => map.addLayer(node.layer));
        }
        if (urlStatePresent) {
            allCompletedLayers.forEach(layer => map.removeLayer(layer));
            const codes = new Set((initialUrl.get('completed') || '').split(',').filter(Boolean));
            completedEntries.filter(node => codes.has(node.shareKey)).forEach(node => node.children.forEach(child => map.addLayer(child.layer)));
        }
        if (initialUrl.has('stamps')) {
            Object.values(stampLayers).forEach(layer => map.removeLayer(layer));
            const codes = new Set(initialUrl.get('stamps').split(',').filter(Boolean));
            stampEntries.filter(node => codes.has(node.shareCode)).forEach(node => map.addLayer(node.layer));
        }
    };
    if (urlStatePresent) applyUrlState();

    const currentShareUrl = () => {
        const params = new URLSearchParams();
        const activeBase = Object.entries(baseLayers).find(([, layer]) => map.hasLayer(layer))?.[0] || 'freemap';
        params.set('base', activeBase);
        const activeSigns = Object.entries(signLayers).filter(([, layer]) => map.hasLayer(layer)).map(([key]) => key === 'turistautak' ? 't' : 'w');
        params.set('signs', activeSigns.length === 2 ? 'b' : activeSigns[0] || 'none');
        params.set('planned', plannedEntries.filter(node => map.hasLayer(node.layer)).map(node => node.shareCode).join(','));
        params.set('completed', completedEntries.filter(node => node.children.some(child => map.hasLayer(child.layer))).map(node => node.shareKey).join(','));
        params.set('stamps', stampEntries.filter(node => map.hasLayer(node.layer)).map(node => node.shareCode).join(','));
        return `${location.origin}${location.pathname}?${params}`;
    };
    const syncUrl = () => history.replaceState(null, '', currentShareUrl());
    map.on('baselayerchange overlayadd overlayremove', syncUrl);
    const shareControl = L.control({ position: 'topright' });
    shareControl.onAdd = () => {
        const container = L.DomUtil.create('div', 'leaflet-bar');
        const button = L.DomUtil.create('button', '', container);
        button.type = 'button'; button.textContent = 'URL megosztása';
        button.title = 'A jelenlegi térképállapotot tartalmazó URL másolása';
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.on(button, 'click', async () => {
            try { await navigator.clipboard.writeText(currentShareUrl()); button.textContent = 'URL másolva'; }
            catch { prompt('Másold ki a megosztható URL-t:', currentShareUrl()); }
            setTimeout(() => { button.textContent = 'URL megosztása'; }, 1800);
        });
        return container;
    };
    shareControl.addTo(map);

    const xmlEscape = value => String(value).replace(/[<>&"']/g, character => ({
        '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
    })[character]);
    const coordinatesToTrackPoints = coordinates => coordinates.map(([longitude, latitude, elevation]) =>
        `      <trkpt lat="${latitude}" lon="${longitude}">${Number.isFinite(elevation) ? `<ele>${elevation}</ele>` : ''}</trkpt>`
    ).join('\n');
    const featureToGpxTrack = ({ track }) => {
        const name = track.properties.filename.replace(/\.gpx$/i, '');
        const segments = track.geometry.type === 'LineString'
            ? [track.geometry.coordinates]
            : track.geometry.type === 'MultiLineString' ? track.geometry.coordinates : [];
        const trackSegments = segments.filter(segment => segment.length).map(segment =>
            `    <trkseg>\n${coordinatesToTrackPoints(segment)}\n    </trkseg>`
        ).join('\n');
        return trackSegments ? `  <trk>\n    <name>${xmlEscape(name)}</name>\n${trackSegments}\n  </trk>` : '';
    };
    const exportControl = L.control({ position: 'topleft' });
    exportControl.onAdd = () => {
        const container = L.DomUtil.create('div', 'leaflet-bar gpx-export-control');
        const button = L.DomUtil.create('button', '', container);
        button.type = 'button';
        button.textContent = 'GPX letöltése';
        button.title = 'A térképen látható útvonalak letöltése egy GPX-fájlban';
        button.setAttribute('aria-label', button.title);
        const updateButton = () => {
            const count = routeFeatures.filter(({ layer }) => map.hasLayer(layer)).length;
            button.disabled = count === 0;
            button.title = count ? `${count} látható útvonal letöltése egy GPX-fájlban` : 'Nincs kijelölt útvonal';
        };
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.on(button, 'click', () => {
            const tracks = routeFeatures.filter(({ layer }) => map.hasLayer(layer)).map(featureToGpxTrack).filter(Boolean);
            if (!tracks.length) return;
            const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Túratérkép" xmlns="http://www.topografix.com/GPX/1/1">\n${tracks.join('\n')}\n</gpx>`;
            const blob = new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'turaterkep-kijelolt-utvonalak.gpx';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        map.on('layeradd layerremove', updateButton);
        updateButton();
        return container;
    };
    exportControl.addTo(map);

    const lineStyleControl = L.control({ position: 'topright' });
    lineStyleControl.onAdd = () => {
        const container = L.DomUtil.create('div', 'leaflet-bar line-style-control');
        container.innerHTML = `
            <details>
                <summary>Vonalstílusok</summary>
                <div class="line-style-panel">
                    <fieldset data-category="planned">
                        <legend>Tervezett túrák</legend>
                        <label>Szín <input type="color" value="${lineStyles.planned.color}" data-property="color"></label>
                        <label>Vastagság <span><input type="range" min="1" max="10" step="1" value="${lineStyles.planned.weight}" data-property="weight"><output>${lineStyles.planned.weight} px</output></span></label>
                        <button type="button">Alaphelyzet</button>
                    </fieldset>
                    <fieldset data-category="completed">
                        <legend>Teljesített túrák</legend>
                        <label>Szín <input type="color" value="${lineStyles.completed.color}" data-property="color"></label>
                        <label>Vastagság <span><input type="range" min="1" max="10" step="1" value="${lineStyles.completed.weight}" data-property="weight"><output>${lineStyles.completed.weight} px</output></span></label>
                        <button type="button">Alaphelyzet</button>
                    </fieldset>
                </div>
            </details>`;
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);

        const saveAndApply = category => {
            routeLayers[category].forEach(layer => layer.setStyle(lineStyles[category]));
            localStorage.setItem('turaterkep-line-styles', JSON.stringify(lineStyles));
        };
        container.querySelectorAll('fieldset').forEach(fieldset => {
            const category = fieldset.dataset.category;
            const colorInput = fieldset.querySelector('[data-property="color"]');
            const weightInput = fieldset.querySelector('[data-property="weight"]');
            const output = fieldset.querySelector('output');
            colorInput.addEventListener('input', () => { lineStyles[category].color = colorInput.value; saveAndApply(category); });
            weightInput.addEventListener('input', () => {
                lineStyles[category].weight = Number(weightInput.value);
                output.textContent = `${weightInput.value} px`;
                saveAndApply(category);
            });
            fieldset.querySelector('button').addEventListener('click', () => {
                lineStyles[category] = { ...defaultLineStyles[category] };
                colorInput.value = lineStyles[category].color;
                weightInput.value = lineStyles[category].weight;
                output.textContent = `${lineStyles[category].weight} px`;
                saveAndApply(category);
            });
        });
        return container;
    };
    lineStyleControl.addTo(map);

    const stampStyleControl = L.control({ position: 'topright' });
    stampStyleControl.onAdd = () => {
        const container = L.DomUtil.create('div', 'leaflet-bar line-style-control stamp-style-control');
        container.innerHTML = `<details><summary>Bélyegzőszínek</summary><div class="line-style-panel">${stampDefinitions.map(([code, name]) => `<label>${name} <input type="color" value="${stampColors[code]}" data-stamp-code="${code}" aria-label="${name} bélyegzőszíne"></label>`).join('')}<button type="button">Alaphelyzet</button></div></details>`;
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        const applyColor = code => {
            stampLayers[code].eachLayer(marker => marker.setIcon(L.divIcon({ className: 'stamp-marker-wrap', html: `<span class="stamp-marker" style="--stamp-color:${stampColors[code]}">✣</span>`, iconSize: [25, 25], iconAnchor: [12, 12] })));
            localStorage.setItem('turaterkep-stamp-styles', JSON.stringify(stampColors));
        };
        container.querySelectorAll('input[type="color"]').forEach(input => input.addEventListener('input', () => {
            stampColors[input.dataset.stampCode] = input.value;
            applyColor(input.dataset.stampCode);
        }));
        container.querySelector('button').addEventListener('click', () => {
            stampDefinitions.forEach(([code, , color]) => {
                stampColors[code] = color;
                container.querySelector(`[data-stamp-code="${code}"]`).value = color;
                applyColor(code);
            });
        });
        return container;
    };
    stampStyleControl.addTo(map);

    //
    // TELJESÍTETT TÚRÁK AUTOMATIKUS BEKAPCSOLÁSA
    //

    if (!urlStatePresent) {
        for (const layer of defaultLayers) {
            map.addLayer(layer);
        }
    }
}
