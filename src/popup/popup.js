document.addEventListener('DOMContentLoaded', () => {
    // Theme Switch logic
    const themeToggle = document.getElementById('themeToggle');
    const rootElement = document.documentElement;

    // Load Theme preference
    chrome.storage.local.get(['themePref'], (result) => {
        if (result.themePref === 'light') {
            rootElement.setAttribute('data-theme', 'light');
            themeToggle.checked = false;
        } else {
            themeToggle.checked = true;
        }
    });

    // Toggle and save theme
    themeToggle.addEventListener('change', (e) => {
        const newTheme = e.target.checked ? 'dark' : 'light';
        if (newTheme === 'light') {
            rootElement.setAttribute('data-theme', 'light');
        } else {
            rootElement.removeAttribute('data-theme');
        }
        chrome.storage.local.set({ themePref: newTheme });
    });

    // Volume Elements
    const volSlider = document.getElementById('volumeSlider');
    const volValueDisplay = document.getElementById('volumeValue');
    const btnVolReset = document.getElementById('btnVolReset');
    const btnVolMute = document.getElementById('btnVolMute');

    // Speed Elements
    const speedSlider = document.getElementById('speedSlider');
    const speedValueDisplay = document.getElementById('speedValue');
    const btnSpeedReset = document.getElementById('btnSpeedReset');
    const btnSpeedFast = document.getElementById('btnSpeedFast');

    // Save Elements
    const btnSaveTab = document.getElementById('btnSaveTab');
    const btnSaveDomain = document.getElementById('btnSaveDomain');
    const btnSaveGlobal = document.getElementById('btnSaveGlobal');
    const btnClearPreset = document.getElementById('btnClearPreset');
    const saveInfo = document.getElementById('saveInfo');

    function getCurrentPreset(tabKey, domainKey, globalKey, callback) {
        chrome.storage.local.get([tabKey, domainKey, globalKey], (result) => {
            if (result[tabKey]) return callback('tab');
            if (domainKey !== 'saved_domain_' && result[domainKey]) return callback('domain');
            if (result[globalKey]) return callback('global');
            callback('none');
        });
    }

    function syncActivePreset(mode, tabKey, domainKey, globalKey, volume, speed) {
        if (mode === 'none') return;

        const payload = { volume, speed };
        if (mode === 'tab') {
            chrome.storage.local.set({ [tabKey]: payload });
        } else if (mode === 'domain') {
            chrome.storage.local.set({ [domainKey]: payload });
        } else if (mode === 'global') {
            chrome.storage.local.set({ [globalKey]: payload });
        }
    }

    // Shared communication logic
    function sendToContentScript(action, value, tabId, storageKey, modeKeys) {
        const data = {};
        data[storageKey] = value;
        chrome.storage.local.set(data);

        if (modeKeys) {
            const currentVolume = parseInt(volSlider.value, 10);
            const currentSpeed = parseInt(speedSlider.value, 10);
            getCurrentPreset(modeKeys.tabKey, modeKeys.domainKey, modeKeys.globalKey, (mode) => {
                syncActivePreset(mode, modeKeys.tabKey, modeKeys.domainKey, modeKeys.globalKey, currentVolume, currentSpeed);
            });
        }

        const convertedValue = action === 'setVolume' ? parseInt(value, 10) / 100 : parseFloat(value) / 100;

        chrome.tabs.sendMessage(tabId, {
            action: action,
            value: convertedValue
        }).catch(err => {
            // First time script injection fallback
            chrome.scripting.executeScript({
                target: { tabId: tabId, allFrames: true },
                files: ['src/content/content.js']
            }).then(() => {
                chrome.tabs.sendMessage(tabId, {
                    action: action,
                    value: convertedValue
                });
            }).catch(e => console.error("Could not inject script: ", e));
        });
    }

    function renderSlider(slider, output, value, text) {
        slider.value = value;
        const fraction = (slider.value - slider.min) / (slider.max - slider.min);
        slider.style.setProperty('--fill', fraction * 100 + '%');
        slider.setAttribute('aria-valuetext', text);
        output.textContent = text;
    }

    function renderVolume(volume) {
        renderSlider(volSlider, volValueDisplay, volume, volume + '%');
        const muted = volSlider.value === '0';
        btnVolMute.classList.toggle('muted', muted);
        btnVolMute.textContent = muted ? 'Unmute' : 'Mute';
    }

    function renderSpeed(speed) {
        renderSlider(speedSlider, speedValueDisplay, speed, (speed / 100).toFixed(2) + '×');
    }

    function updateVolume(volume, tabId, modeKeys) {
        renderVolume(volume);
        sendToContentScript('setVolume', Number(volume), tabId, 'tab_volume_' + tabId, modeKeys);
    }

    function updateSpeed(speed, tabId, modeKeys) {
        renderSpeed(speed);
        sendToContentScript('setSpeed', Number(speed), tabId, 'tab_speed_' + tabId, modeKeys);
    }

    function applyToUI(volume, speed) {
        renderVolume(volume);
        renderSpeed(speed);
    }

    // Initialize State for current tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs.length === 0) return;
        const activeTab = tabs[0];
        const tabId = activeTab.id;

        let domain = '';
        try {
            if (activeTab.url) {
                domain = new URL(activeTab.url).hostname;
            }
        } catch (e) { }

        if (domain) document.getElementById('site').textContent = domain;
        btnSaveDomain.disabled = !domain;

        const tabKey = `saved_tab_${tabId}`;
        const domainKey = `saved_domain_${domain}`;
        const globalKey = 'saved_global';
        const modeKeys = { tabKey, domainKey, globalKey };

        // 1. Load contextually: Check if we have a saved state for this tab/domain/global
        function loadContext() {
            chrome.storage.local.get([tabKey, domainKey, globalKey], (result) => {
                let vol = 100;
                let speed = 100;

                if (result[tabKey]) {
                    vol = result[tabKey].volume;
                    speed = result[tabKey].speed;
                } else if (domain && result[domainKey]) {
                    vol = result[domainKey].volume;
                    speed = result[domainKey].speed;
                } else if (result[globalKey]) {
                    vol = result[globalKey].volume;
                    speed = result[globalKey].speed;
                }

                applyToUI(vol, speed);
                updateSaveUI();
            });
        }

        // Try to get live state from content script first
        chrome.tabs.sendMessage(tabId, { action: 'getState' })
            .then((response) => {
                if (response && response.volume !== undefined) {
                    applyToUI(response.volume, response.speed);
                    updateSaveUI();
                } else {
                    loadContext();
                }
            })
            .catch(() => loadContext());

        // Live sync: Listen for updates from the Overlay
        chrome.runtime.onMessage.addListener((message, sender) => {
            if (message.action === 'persistState' && sender.tab?.id === tabId) {
                applyToUI(message.volume, message.speed);
            }
        });

        // Sync save UI when the overlay changes mode (storage keys change)
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== 'local') return;
            const relevantKeys = [tabKey, domainKey, globalKey];
            if (relevantKeys.some(k => k in changes)) {
                updateSaveUI();
            }
        });

        // Event Listeners
        volSlider.addEventListener('input', (e) => updateVolume(e.target.value, tabId, modeKeys));
        btnVolReset.addEventListener('click', () => updateVolume(100, tabId, modeKeys));
        btnVolMute.addEventListener('click', () => {
            const currentVol = parseInt(volSlider.value, 10);
            updateVolume(currentVol === 0 ? 100 : 0, tabId, modeKeys);
        });

        speedSlider.addEventListener('input', (e) => updateSpeed(e.target.value, tabId, modeKeys));
        btnSpeedReset.addEventListener('click', () => updateSpeed(100, tabId, modeKeys));
        btnSpeedFast.addEventListener('click', () => updateSpeed(200, tabId, modeKeys));

        function updateSaveUI() {
            getCurrentPreset(tabKey, domainKey, globalKey, (mode) => {
                btnSaveTab.setAttribute('aria-pressed', mode === 'tab');
                btnSaveDomain.setAttribute('aria-pressed', mode === 'domain');
                btnSaveGlobal.setAttribute('aria-pressed', mode === 'global');
                btnClearPreset.disabled = mode === 'none';
                saveInfo.textContent = {
                    tab: 'Saved for this tab until you close it.',
                    domain: 'Saved for ' + domain + '.',
                    global: 'Saved for all sites.',
                    none: 'No preset saved.'
                }[mode];
            });
        }

        const notifyOverlay = () => {
            chrome.tabs.sendMessage(tabId, { action: 'refreshPreset' }).catch(() => {});
        };

        btnSaveTab.addEventListener('click', () => {
            // Auto-switch: Tab is highest, just save it
            const payload = { [tabKey]: { volume: parseInt(volSlider.value, 10), speed: parseInt(speedSlider.value, 10) } };
            chrome.storage.local.set(payload, () => { updateSaveUI(); notifyOverlay(); });
        });

        btnSaveDomain.addEventListener('click', () => {
            if (!domain) return;
            // Auto-switch: Clear Tab preset so Domain can take over immediately
            const payload = { [domainKey]: { volume: parseInt(volSlider.value, 10), speed: parseInt(speedSlider.value, 10) } };
            chrome.storage.local.remove([tabKey], () => {
                chrome.storage.local.set(payload, () => { updateSaveUI(); notifyOverlay(); });
            });
        });

        btnSaveGlobal.addEventListener('click', () => {
            // Auto-switch: Clear Tab and Domain presets so Global can take over immediately
            const payload = { [globalKey]: { volume: parseInt(volSlider.value, 10), speed: parseInt(speedSlider.value, 10) } };
            chrome.storage.local.remove([tabKey, domainKey], () => {
                chrome.storage.local.set(payload, () => { updateSaveUI(); notifyOverlay(); });
            });
        });

        btnClearPreset.addEventListener('click', () => {
            // Smart clear: only remove the highest-priority active layer so the page
            // falls back to the next layer (Tab -> Domain -> Global -> default).
            chrome.storage.local.get([tabKey, domainKey, globalKey], (result) => {
                let keyToRemove = null;
                if (result[tabKey])                    keyToRemove = tabKey;
                else if (domain && result[domainKey]) keyToRemove = domainKey;
                else if (result[globalKey])            keyToRemove = globalKey;

                if (keyToRemove) {
                    chrome.storage.local.remove([keyToRemove], () => { loadContext(); notifyOverlay(); });
                } else {
                    updateSaveUI();
                }
            });
        });
    });
});
