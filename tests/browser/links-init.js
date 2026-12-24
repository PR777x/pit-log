// The test page has no service worker; a stand-in lets a test play a notification tap.
Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(new EventTarget(), { controller: null, ready: new Promise(() => {}), register: async () => ({ update() {}, addEventListener() {} }), getRegistration: async () => null, getRegistrations: async () => [] }) });
