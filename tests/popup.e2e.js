const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');

(async () => {
    const browser = await puppeteer.launch({
        pipe: true,
        enableExtensions: [path.resolve(__dirname, '..')]
    });
    try {
        const worker = await browser.waitForTarget(target => target.type() === 'service_worker');
        const popup = await browser.newPage();
        // Keep a web tab active while loading the popup in a background page.
        const tab = await browser.newPage();
        await tab.setRequestInterception(true);
        tab.on('request', request => request.respond({ contentType: 'text/html', body: '<video></video>' }));
        await tab.goto('https://media.example.org/');
        await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
        await popup.waitForSelector('#btnSaveGlobal[aria-pressed=false]');
        const click = id => popup.$eval('#' + id, button => button.click());
        assert.equal(await popup.$eval('#site', el => el.textContent), 'media.example.org');
        await click('btnVolMute');
        assert.equal(await popup.$eval('#volumeValue', el => el.value), '0%');
        await click('btnVolReset');
        assert.equal(await popup.$eval('#volumeValue', el => el.value), '100%');
        await click('btnSpeedFast');
        assert.equal(await popup.$eval('#speedValue', el => el.value), '2.00×');
        await click('themeToggle');
        await popup.waitForSelector('html[data-theme=light]');
        for (const scope of ['Global', 'Domain', 'Tab']) {
            await click('btnSave' + scope);
            await popup.waitForSelector('#btnSave' + scope + '[aria-pressed=true]');
        }
        await click('btnClearPreset');
        await popup.waitForSelector('#btnSaveDomain[aria-pressed=true]');
        console.log('PASS: popup controls, theme and preset fallback');
    } finally {
        await browser.close();
    }
})();
