// Tiny stand-in for Leaflet in tests: records markers so the smoke test can count them.
(() => { const chain = o => new Proxy(o, { get: (t, k) => k in t ? t[k] : () => t });
  window.__MARKERS = 0;
  window.L = { map: el => { el.classList.add('fake-map'); return chain({ fitBounds() { return this; }, setView() { return this; } }); },
    tileLayer: () => chain({ addTo() { return this; } }),
    layerGroup: () => chain({ addTo() { return this; }, clearLayers() { window.__MARKERS = 0; return this; } }),
    circleMarker: () => chain({ bindPopup() { return this; }, addTo() { window.__MARKERS++; return this; } }) }; })();
