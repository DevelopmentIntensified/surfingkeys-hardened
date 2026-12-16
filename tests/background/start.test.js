import {
    _save,
    extendObject,
    getSubSettings,
    start,
} from '../../src/background/start.js';
import {
    createBrowserStub,
    createChromeMock,
    flushPromises,
    mockFetchFailure,
    mockFetchText,
} from './chromeMock.js';

describe('extendObject', () => {
    it('copies own enumerable properties from source to target', () => {
        const target = {a: 1};
        extendObject(target, {b: 2, c: 3});
        expect(target).toEqual({a: 1, b: 2, c: 3});
    });

    it('overwrites existing keys on target', () => {
        const target = {a: 1};
        extendObject(target, {a: 99});
        expect(target).toEqual({a: 99});
    });

    it('mutates and returns nothing', () => {
        const target = {};
        expect(extendObject(target, {x: 1})).toBeUndefined();
        expect(target).toEqual({x: 1});
    });
});

describe('getSubSettings', () => {
    const set = {a: 1, b: 2, c: 3};

    it('returns the whole set when keys is null/undefined/""', () => {
        expect(getSubSettings(set)).toBe(set);
        expect(getSubSettings(set, null)).toBe(set);
        expect(getSubSettings(set, "")).toBe(set);
    });

    it('picks a single key when given a string', () => {
        expect(getSubSettings(set, 'b')).toEqual({b: 2});
    });

    it('picks multiple keys when given an array', () => {
        expect(getSubSettings(set, ['a', 'c'])).toEqual({a: 1, c: 3});
    });

    it('preserves undefined for keys missing from the set', () => {
        expect(getSubSettings(set, ['a', 'missing'])).toEqual({a: 1, missing: undefined});
    });
});

describe('_save', () => {
    let syncStorage;
    let localStorage;
    let textEncoder;

    beforeEach(() => {
        global.chrome = {
            storage: {
                sync: {},
                local: {},
            },
        };
        syncStorage = global.chrome.storage.sync;
        localStorage = global.chrome.storage.local;
        textEncoder = new TextEncoder();
    });

    const mockFetchContent = (content, contentType) => {
        global.fetch = jest.fn().mockResolvedValue({
            headers: {get: () => contentType},
            arrayBuffer: () => Promise.resolve(textEncoder.encode(content).buffer),
        });
    };

    it('strips localPath/snippets before saving to sync storage', () => {
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        syncStorage.set = set;
        _save(syncStorage, {localPath: 'file:///x', snippets: 's', a: 1, b: 2}, () => {});
        expect(set).toHaveBeenCalledWith({a: 1, b: 2}, expect.any(Function));
        expect(set.mock.calls[0][0]).not.toHaveProperty('localPath');
        expect(set.mock.calls[0][0]).not.toHaveProperty('snippets');
    });

    it('keeps typed history out of sync storage', () => {
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        syncStorage.set = set;
        _save(syncStorage, {savedAt: 1, findHistory: ['secret'], cmdHistory: ['x'], OmniQueryHistory: ['y'], theme: 't'}, () => {});
        expect(set).toHaveBeenCalledWith({savedAt: 1, theme: 't'}, expect.any(Function));
    });

    it('still keeps typed history in local storage', () => {
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        localStorage.set = set;
        _save(localStorage, {savedAt: 1, findHistory: ['kept']}, () => {});
        expect(set).toHaveBeenCalledWith({savedAt: 1, findHistory: ['kept']}, expect.any(Function));
    });

    it('does not write to sync storage when only one key remains after stripping', () => {
        const set = jest.fn();
        syncStorage.set = set;
        _save(syncStorage, {localPath: 'file:///x'}, () => {});
        expect(set).not.toHaveBeenCalled();
    });

    it('writes directly to sync storage when no localPath is present', () => {
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        syncStorage.set = set;
        _save(syncStorage, {a: 1, b: 2}, () => {});
        expect(set).toHaveBeenCalledWith({a: 1, b: 2}, expect.any(Function));
    });

    it('fetches snippets from localPath and caches them in local storage', async () => {
        mockFetchContent('snippet-data', null);
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        localStorage.set = set;
        await new Promise((resolve) => {
            _save(localStorage, {localPath: 'file:///home/me/sk.js', snippets: 'stale'}, resolve);
        });
        expect(global.fetch).toHaveBeenCalledWith('file:///home/me/sk.js', expect.objectContaining({method: 'GET'}));
        expect(set).toHaveBeenCalledWith({localPath: 'file:///home/me/sk.js', snippets: 'snippet-data'}, expect.any(Function));
    });

    it('never fetches a localPath that is a web address', async () => {
        mockFetchContent('snippet-data', null);
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        localStorage.set = set;
        await new Promise((resolve) => {
            _save(localStorage, {localPath: 'https://evil.example/sk.js', snippets: 'stale'}, resolve);
        });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('writes directly to local storage when no localPath is present', () => {
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        localStorage.set = set;
        _save(localStorage, {a: 1}, () => {});
        expect(set).toHaveBeenCalledWith({a: 1}, expect.any(Function));
    });

    it('still saves the other settings when the localPath file cannot be read', async () => {
        mockFetchFailure(new Error('offline'));
        const set = jest.fn().mockImplementation((data, cb) => cb && cb());
        localStorage.set = set;
        await new Promise((resolve) => {
            _save(localStorage, {localPath: 'file:///x', showAdvanced: true}, resolve);
        });
        // No `snippets` key, so the copy already in storage is left in place.
        expect(set).toHaveBeenCalledWith({localPath: 'file:///x', showAdvanced: true}, expect.any(Function));
    });
});

describe('start', () => {
    const TABS = [
        {id: 11, index: 0, windowId: 1, url: 'https://a.example/', title: 'A', active: false, pinned: false},
        {id: 12, index: 1, windowId: 1, url: 'https://b.example/', title: 'B', active: true, pinned: false},
        {id: 13, index: 2, windowId: 1, url: 'https://c.example/', title: 'C', active: false, pinned: true},
        {id: 21, index: 0, windowId: 2, url: 'https://d.example/', title: 'D', active: true, pinned: false},
    ];

    // Boot start() against fake extension APIs and hand back everything a test
    // needs to poke at it. `beforeStart` runs against the mock before start() is
    // called, for the boot-time settings load.
    const bootstrap = ({chrome: chromeOpts, browser: browserOpts, beforeStart} = {}) => {
        const chrome = createChromeMock({tabs: TABS.map((t) => ({...t})), ...chromeOpts});
        global.chrome = chrome;
        const browser = createBrowserStub(browserOpts);
        beforeStart && beforeStart(chrome);
        const returned = start(browser);
        // Settings writes land in chrome.storage.local via _save(). Read the
        // accumulated store rather than the call arguments: _save() mutates the
        // diff object it is handed (its sync branch strips localPath/snippets).
        const stored = () => chrome.storage.local.data;
        // _broadcastSettings() posts one message per tab, all sharing the same
        // settings object, so a single broadcast shows up once per open tab.
        const broadcasts = () => chrome.tabs.sendMessage.mock.calls
            .filter((c) => c[1] && c[1].subject === 'settingsUpdated')
            .map((c) => c[1].settings);
        // start() registers exactly one runtime.onMessage listener: the dispatcher.
        // Everything it does is reachable only through the listeners it registers,
        // so drive it the way the browser does.
        const dispatch = (message, sender = {}) => {
            const sendResponse = jest.fn();
            const kept = chrome.runtime.onMessage.listeners[0](message, sender, sendResponse);
            return {sendResponse, kept};
        };
        return {returned, chrome, browser, dispatch, stored, broadcasts};
    };

    // Mirror RUNTIME() in src/content_scripts/common/runtime.js: the payload keys
    // come first and `action`/`needResponse` are appended. updateInputHistory
    // depends on that ordering (it reads the first key of the message).
    const runtimeMessage = (action, args = {}, needResponse = false) => {
        args.action = action;
        args.needResponse = needResponse;
        return args;
    };

    const senderFor = (tabId) => {
        const tab = TABS.find((t) => t.id === tabId);
        return {tab: {...tab}, frameId: 0, url: tab.url, origin: new URL(tab.url).origin};
    };

    describe('initialization', () => {
        it('publishes its handlers through runtime.onMessage rather than a return value', () => {
            const {returned, dispatch} = bootstrap();
            // start() returns nothing: the adapters in src/background/{chrome,firefox}.js
            // call it for its side effects only.
            expect(returned).toBeUndefined();
            expect(dispatch({action: 'getTopURL', needResponse: true}, senderFor(12)).sendResponse)
                .toHaveBeenCalledWith({url: 'https://b.example/'});
            expect(dispatch({action: 'getQueueURLs', needResponse: true}, {}).sendResponse)
                .toHaveBeenCalledWith({queueURLs: []});
        });

        it('asks the browser adapter for the new tab url', () => {
            const {browser} = bootstrap();
            expect(browser._setNewTabUrl).toHaveBeenCalled();
        });


        it('subscribes to the tab, window and command events it needs', () => {
            const {chrome} = bootstrap();
            expect(chrome.tabs.onRemoved.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onUpdated.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onCreated.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onMoved.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onActivated.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onDetached.addListener).toHaveBeenCalled();
            expect(chrome.tabs.onAttached.addListener).toHaveBeenCalled();
            expect(chrome.windows.onFocusChanged.addListener).toHaveBeenCalled();
            expect(chrome.commands.onCommand.addListener).toHaveBeenCalled();
            expect(chrome.runtime.onMessage.listeners).toHaveLength(1);
        });

        it('wires up the user script world on MV3', () => {
            const {chrome} = bootstrap({chrome: {manifestVersion: 3}});
            expect(chrome.runtime.onUserScriptMessage.listeners).toHaveLength(1);
            expect(chrome.runtime.onInstalled.listeners).toHaveLength(1);

            chrome.runtime.onInstalled.fire({reason: 'install'});
            expect(chrome.userScripts.configureWorld).toHaveBeenCalledWith(
                expect.objectContaining({messaging: true}));
        });

        it('marks messages arriving from a user script and dispatches them', () => {
            const {chrome} = bootstrap();
            const sendResponse = jest.fn();
            const message = {action: 'getTopURL', needResponse: true};
            chrome.runtime.onUserScriptMessage.fire(message, senderFor(12), sendResponse);
            expect(message.fromUserScript).toBe(true);
            expect(sendResponse).toHaveBeenCalledWith({url: 'https://b.example/'});
        });

        it('does not touch the user script APIs on MV2', () => {
            const {chrome} = bootstrap({chrome: {manifestVersion: 2}});
            expect(chrome.runtime.onUserScriptMessage.addListener).not.toHaveBeenCalled();
            expect(chrome.runtime.onInstalled.addListener).not.toHaveBeenCalled();
        });

        it('falls back to an empty container list when the adapter has no container support', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getContainers', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({containers: []});
        });
    });

    describe('message dispatch', () => {
        it('routes a message to the handler named by its action', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getTopURL', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({url: 'https://b.example/'});
        });

        it('answers synchronously and closes the port when the handler returns a result', () => {
            const {dispatch} = bootstrap();
            const message = {action: 'getTopURL', needResponse: true};
            const {kept, sendResponse} = dispatch(message, senderFor(12));
            // false => "I already responded, don't keep the port open".
            expect(kept).toBe(false);
            expect(message.needResponse).toBe(false);
            expect(sendResponse).toHaveBeenCalledTimes(1);
        });

        it('keeps the port open and queues the message when the handler responds later', () => {
            const {chrome, dispatch} = bootstrap();
            let deliverVoices;
            chrome.tts.getVoices = jest.fn((cb) => {
                deliverVoices = cb;
            });

            const message = {action: 'getVoices', needResponse: true};
            const {kept, sendResponse} = dispatch(message, senderFor(12));

            // true => "I'll call sendResponse asynchronously, keep the port open".
            expect(kept).toBe(true);
            expect(sendResponse).not.toHaveBeenCalled();

            deliverVoices([{voiceName: 'Alex'}]);
            expect(sendResponse).toHaveBeenCalledWith({voices: [{voiceName: 'Alex'}]});
        });

        it('does not respond when the sender did not ask for one', () => {
            const {dispatch} = bootstrap();
            const {sendResponse, kept} = dispatch({action: 'getTopURL'}, senderFor(12));
            expect(sendResponse).not.toHaveBeenCalled();
            expect(kept).toBeUndefined();
        });

        it('logs and ignores an unknown action instead of throwing', () => {
            const log = jest.spyOn(console, 'log').mockImplementation(() => {});
            const {dispatch} = bootstrap();
            expect(() => dispatch({action: 'noSuchAction', needResponse: true})).not.toThrow();
            expect(log).toHaveBeenCalledWith(expect.stringContaining('unexpected runtime message'));
            log.mockRestore();
        });
    });

    describe('getState', () => {
        const stateFor = (settings, message = {}, tabId = 12) => {
            const {dispatch} = bootstrap({browser: {settings}});
            const {sendResponse} = dispatch(
                {action: 'getState', needResponse: true, ...message}, senderFor(tabId));
            return sendResponse.mock.calls[0][0];
        };

        it('is enabled when nothing blocks the url', () => {
            expect(stateFor({blocklist: {}}).state).toBe('enabled');
        });

        it('is disabled everywhere when the blocklist holds the global pattern', () => {
            expect(stateFor({blocklist: {'.*': 1}}).state).toBe('disabled');
        });

        it('is disabled for a blocklisted origin only', () => {
            expect(stateFor({blocklist: {'https://b.example': 1}}).state).toBe('disabled');
            expect(stateFor({blocklist: {'https://other.example': 1}}).state).toBe('enabled');
        });

        it('is disabled when the blocklist pattern matches the url', () => {
            const message = {blocklistPattern: {source: 'b\\.example', flags: ''}};
            expect(stateFor({blocklist: {}}, message).state).toBe('disabled');
        });

        it('is lurking when the lurking pattern matches the url', () => {
            const message = {lurkingPattern: {source: 'b\\.example', flags: ''}};
            expect(stateFor({blocklist: {}}, message).state).toBe('lurking');
        });

        it('passes the pdf viewer setting back to the content script', () => {
            const res = stateFor({blocklist: {}, noPdfViewer: true});
            expect(res).toMatchObject({noPdfViewer: true});
            expect(res).not.toHaveProperty('proxyMode');
        });
    });

    describe('per-tab url bookkeeping', () => {
        it('records the urls a tab visits and reports them back', () => {
            const {dispatch} = bootstrap();
            dispatch({action: 'tabURLAccessed', url: 'https://b.example/one', title: 'One'}, senderFor(12));
            dispatch({action: 'tabURLAccessed', url: 'https://b.example/two', title: 'Two'}, senderFor(12));

            const {sendResponse} = dispatch({action: 'getTabURLs', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({urls: [
                {url: 'https://b.example/one', title: 'One'},
                {url: 'https://b.example/two', title: 'Two'},
            ]});
        });

        it('keeps each tab\'s urls separate', () => {
            const {dispatch} = bootstrap();
            dispatch({action: 'tabURLAccessed', url: 'https://a.example/x', title: 'X'}, senderFor(11));
            const {sendResponse} = dispatch({action: 'getTabURLs', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({urls: []});
        });

        it('reports no tab index while tab indices are hidden', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'tabURLAccessed', needResponse: true, url: 'u', title: 't'}, senderFor(13));
            expect(sendResponse).toHaveBeenCalledWith({active: false, index: 0});
        });

        it('reports a 1-based tab index once showTabIndices is switched on', () => {
            const {dispatch} = bootstrap();
            dispatch({action: 'updateSettings', scope: 'snippets', settings: {showTabIndices: true}}, {});
            const {sendResponse} = dispatch(
                {action: 'tabURLAccessed', needResponse: true, url: 'u', title: 't'}, senderFor(13));
            // tab 13 sits at index 2
            expect(sendResponse).toHaveBeenCalledWith({active: false, index: 3});
        });

        it('returns an empty url for a sender that is not a tab', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getTopURL', needResponse: true}, {});
            expect(sendResponse).toHaveBeenCalledWith({url: ''});
        });
    });

    describe('queued urls', () => {
        it('accumulates, reports and clears the queue', () => {
            const {dispatch} = bootstrap();
            dispatch({action: 'queueURLs', urls: ['https://1.example/']}, {});
            dispatch({action: 'queueURLs', urls: ['https://2.example/', 'https://3.example/']}, {});

            let res = dispatch({action: 'getQueueURLs', needResponse: true}, {});
            expect(res.sendResponse).toHaveBeenCalledWith({
                queueURLs: ['https://1.example/', 'https://2.example/', 'https://3.example/'],
            });

            dispatch({action: 'clearQueueURLs'}, {});
            res = dispatch({action: 'getQueueURLs', needResponse: true}, {});
            expect(res.sendResponse).toHaveBeenCalledWith({queueURLs: []});
        });

        it('opens the next queued url when a tab closes', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'queueURLs', urls: ['https://queued.example/']}, {});
            chrome.tabs.onRemoved.fire(12);
            expect(chrome.tabs.create).toHaveBeenCalledWith({active: false, url: 'https://queued.example/'});
        });
    });

    describe('tab navigation', () => {
        it('focuses the nth tab of the current window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'focusTabByIndex', repeats: 2}, senderFor(12));
            expect(chrome.tabs.update).toHaveBeenCalledWith(12, {active: true});
        });

        it('ignores an out-of-range tab index', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'focusTabByIndex', repeats: 99}, senderFor(12));
            dispatch({action: 'focusTabByIndex', repeats: 0}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalled();
        });

        it('moves to the next tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'nextTab', repeats: 1}, senderFor(11));
            expect(chrome.tabs.update).toHaveBeenCalledWith(12, {active: true});
        });

        it('wraps from the first tab to the last going backwards', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'previousTab', repeats: 1}, senderFor(11));
            expect(chrome.tabs.update).toHaveBeenCalledWith(13, {active: true});
        });

        it('wraps from the last tab to the first going forwards', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'nextTab', repeats: 1}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('returns to the previously activated tab', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.onActivated.fire({tabId: 11, windowId: 1});
            chrome.tabs.onActivated.fire({tabId: 13, windowId: 1});
            chrome.tabs.update.mockClear();

            dispatch({action: 'goToLastTab'}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('does nothing for goToLastTab without any tab history', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'goToLastTab'}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalled();
        });

        it('focuses the window first when the target tab lives elsewhere', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'focusTab', tabId: 21, windowId: 2}, senderFor(12));
            expect(chrome.windows.update).toHaveBeenCalledWith(2, {focused: true}, expect.any(Function));
            expect(chrome.tabs.update).toHaveBeenCalledWith(21, {active: true});
        });
    });

    describe('tab manipulation', () => {
        it('closes the requested tab ids', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeTabByIds', tabIds: [11, 13]}, senderFor(12));
            expect(chrome.tabs.remove).toHaveBeenCalledWith([11, 13]);
        });

        it('toggles the pinned state of the active tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'togglePinTab'}, senderFor(12));
            // tab 12 is the active tab of window 1 and is unpinned
            expect(chrome.tabs.update).toHaveBeenCalledWith(12, {pinned: true});
        });
    });

    describe('keyboard commands', () => {
        const fireCommand = (setup, command) => {
            const booted = bootstrap(setup);
            booted.chrome.commands.onCommand.fire(command);
            return booted;
        };

        it('closes the active tab', () => {
            const {chrome} = fireCommand({}, 'closeTab');
            expect(chrome.tabs.remove).toHaveBeenCalledWith(12);
        });

        it('cycles to the next tab, wrapping at the end', () => {
            const {chrome} = fireCommand({chrome: {currentWindowId: 2}}, 'nextTab');
            // window 2 holds a single tab, so next wraps back onto itself
            expect(chrome.tabs.update).toHaveBeenCalledWith(21, {active: true});
        });

        it('cycles to the previous tab', () => {
            const {chrome} = fireCommand({}, 'previousTab');
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('reloads every tab and restarts the extension', () => {
            const {chrome} = fireCommand({}, 'restartext');
            expect(chrome.tabs.reload).toHaveBeenCalledTimes(4);
            expect(chrome.runtime.reload).toHaveBeenCalled();
        });

        it('ignores commands it does not own', () => {
            const {chrome} = fireCommand({}, 'someOtherCommand');
            expect(chrome.tabs.remove).not.toHaveBeenCalled();
            expect(chrome.tabs.update).not.toHaveBeenCalled();
        });
    });

    describe('tab event notifications', () => {
        it('tells the newly activated tab it is active, and deactivates the previous one', () => {
            const {chrome} = bootstrap();
            chrome.tabs.onActivated.fire({tabId: 11, windowId: 1});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(11, {subject: 'tabActivated'}, {frameId: 0});

            chrome.tabs.sendMessage.mockClear();
            chrome.tabs.onActivated.fire({tabId: 12, windowId: 1});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(11, {subject: 'tabDeactivated'}, {frameId: 0});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(12, {subject: 'tabActivated'}, {frameId: 0});
        });

        it('forwards a title change when the adapter opts in', () => {
            const {chrome} = bootstrap();
            chrome.tabs.onUpdated.fire(12, {title: 'New title'}, TABS[1]);
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, {subject: 'titleChanged', changeInfo: {title: 'New title'}}, {frameId: 0});
        });

        it('does not forward a title change when the adapter opts out', () => {
            const {chrome} = bootstrap({browser: {detectTabTitleChange: false}});
            chrome.tabs.onUpdated.fire(12, {title: 'New title'}, TABS[1]);
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
        });

        it('broadcasts tab indices on reorder only while showTabIndices is on', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.onMoved.fire();
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();

            dispatch({action: 'updateSettings', scope: 'snippets', settings: {showTabIndices: true}}, {});
            chrome.tabs.onMoved.fire();
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(11, {subject: 'tabIndexChange', index: 1}, {frameId: 0});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(12, {subject: 'tabIndexChange', index: 2}, {frameId: 0});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(13, {subject: 'tabIndexChange', index: 3}, {frameId: 0});
        });

        it('forgets a tab\'s recorded urls once it is closed', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'tabURLAccessed', url: 'https://b.example/one', title: 'One'}, senderFor(12));
            chrome.tabs.onRemoved.fire(12);

            const {sendResponse} = dispatch({action: 'getTabURLs', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({urls: []});
        });
    });

    describe('blocklist and mouse query toggles', () => {
        it('adds the sender origin to the blocklist and reports the new state', () => {
            const {dispatch} = bootstrap({browser: {settings: {blocklist: {}}}});
            const {sendResponse} = dispatch({action: 'toggleBlocklist', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({
                state: 'disabled',
                blocklist: {'https://b.example': 1},
                url: 'https://b.example',
            });
        });

        it('removes an already blocklisted origin', () => {
            const {dispatch} = bootstrap({
                browser: {settings: {blocklist: {'https://b.example': 1}}},
            });
            const {sendResponse} = dispatch({action: 'toggleBlocklist', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({
                state: 'enabled',
                blocklist: {},
                url: 'https://b.example',
            });
        });

        it('toggles globally when the sender is the extension itself', () => {
            const {dispatch} = bootstrap({browser: {settings: {blocklist: {}}}});
            const sender = {origin: 'chrome-extension://surfingkeys', frameId: 0};
            const {sendResponse} = dispatch({action: 'toggleBlocklist', needResponse: true}, sender);
            expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({
                url: '.*',
                blocklist: {'.*': 1},
            }));
        });

        it('persists and broadcasts the updated blocklist', () => {
            const {dispatch, stored, broadcasts} = bootstrap({browser: {settings: {blocklist: {}}}});
            dispatch({action: 'toggleBlocklist', needResponse: true}, senderFor(12));
            expect(stored()).toMatchObject({blocklist: {'https://b.example': 1}});
            expect(stored().savedAt).toEqual(expect.any(Number));
            // one broadcast per open tab, all carrying the same settings object
            expect(broadcasts()).toHaveLength(4);
            expect(broadcasts()[0]).toMatchObject({blocklist: {'https://b.example': 1}});
        });

        it('adds then removes an origin from the mouse-select-to-query list', () => {
            let boot = bootstrap({browser: {settings: {mouseSelectToQuery: []}}});
            boot.dispatch({action: 'toggleMouseQuery', origin: 'https://b.example'}, senderFor(12));
            expect(boot.stored()).toMatchObject({mouseSelectToQuery: ['https://b.example']});

            boot = bootstrap({browser: {settings: {mouseSelectToQuery: ['https://b.example']}}});
            boot.dispatch({action: 'toggleMouseQuery', origin: 'https://b.example'}, senderFor(12));
            expect(boot.stored()).toMatchObject({mouseSelectToQuery: []});
        });

        it('ignores a mouse query toggle coming from an extension page', () => {
            const {chrome, dispatch} = bootstrap({browser: {settings: {mouseSelectToQuery: []}}});
            const sender = {tab: {id: 5, url: 'chrome-extension://surfingkeys/pages/frontend.html'}, frameId: 0};
            dispatch({action: 'toggleMouseQuery', origin: 'x'}, sender);
            expect(chrome.storage.local.set).not.toHaveBeenCalled();
        });
    });

    describe('vim marks', () => {
        it('stores a new mark', () => {
            const {dispatch, stored} = bootstrap({browser: {settings: {marks: {}}}});
            dispatch({action: 'addVIMark', mark: {a: {url: 'https://a.example/'}}}, senderFor(12));
            expect(stored()).toMatchObject({marks: {a: {url: 'https://a.example/'}}});
        });

        it('activates the existing tab when jumping to a mark', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {marks: {a: {url: 'https://a.example/'}}}},
            });
            dispatch({action: 'jumpVIMark', mark: 'a'}, senderFor(12));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('queues the saved scroll position when jumping to a mark', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {marks: {a: {url: 'https://a.example/', scrollTop: 240}}}},
            });
            dispatch({action: 'jumpVIMark', mark: 'a'}, senderFor(12));
            // the position is delivered to the tab the next time it reports a url
            dispatch({action: 'tabURLAccessed', url: 'https://a.example/', title: 'A'}, senderFor(11));
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                11, {subject: 'setScrollPos', scrollLeft: undefined, scrollTop: 240}, {frameId: 0});
        });

        it('opens a new tab when no tab holds the marked url', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {marks: {a: {url: 'https://gone.example/'}}}},
            });
            dispatch({action: 'jumpVIMark', mark: 'a'}, senderFor(12));
            expect(chrome.tabs.create).toHaveBeenCalledWith(
                expect.objectContaining({url: 'https://gone.example/', active: true}),
                expect.any(Function));
        });

        it('does nothing for an unknown mark', () => {
            const {chrome, dispatch} = bootstrap({browser: {settings: {marks: {}}}});
            dispatch({action: 'jumpVIMark', mark: 'zz'}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalled();
            expect(chrome.tabs.create).not.toHaveBeenCalled();
        });

        it('drops a mark through removeURL', () => {
            const {dispatch, stored} = bootstrap({
                browser: {settings: {marks: {a: 1, b: 2}}},
            });
            const {sendResponse} = dispatch({action: 'removeURL', needResponse: true, uid: 'Ma'}, senderFor(12));
            expect(stored()).toMatchObject({marks: {b: 2}});
            expect(sendResponse).toHaveBeenCalledWith({response: 'Done'});
        });
    });

    describe('settings', () => {
        it('wipes both storage areas and republishes defaults on reset', () => {
            const {chrome, dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'resetSettings', needResponse: true}, senderFor(12));
            expect(chrome.storage.local.clear).toHaveBeenCalled();
            expect(chrome.storage.sync.clear).toHaveBeenCalled();
            expect(sendResponse).toHaveBeenCalledWith({settings: expect.objectContaining({blocklist: {}})});
        });

        it('returns a settings subset for a specific key', () => {
            const {dispatch} = bootstrap({browser: {settings: {blocklist: {x: 1}, marks: {m: 2}}}});
            const {sendResponse} = dispatch({action: 'getSettings', needResponse: true, key: 'marks'}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({settings: {marks: {m: 2}}});
        });

        it('reads straight through the adapter for the RAW key', () => {
            const {browser, dispatch} = bootstrap({browser: {settings: {marks: {m: 2}}}});
            const message = {action: 'getSettings', needResponse: true, key: 'RAW'};
            dispatch(message, senderFor(12));
            expect(browser.loadRawSettings).toHaveBeenLastCalledWith('', expect.any(Function));
            expect(message.key).toBe('');
        });

        it('decorates a full settings request with runtime capabilities', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({settings: expect.objectContaining({
                isMV3: true,
                isUserScriptsAvailable: true,
            })});
        });

        it('reports userScripts as unavailable when the API is missing', () => {
            const chromeMock = createChromeMock({tabs: TABS.map((t) => ({...t}))});
            delete chromeMock.userScripts;
            global.chrome = chromeMock;
            start(createBrowserStub());
            const sendResponse = jest.fn();
            chromeMock.runtime.onMessage.listeners[0](
                {action: 'getSettings', needResponse: true}, senderFor(12), sendResponse);
            expect(sendResponse).toHaveBeenCalledWith({settings: expect.objectContaining({
                isUserScriptsAvailable: false,
            })});
        });

        it('persists and broadcasts a normal settings update', () => {
            const {dispatch, stored, broadcasts} = bootstrap();
            dispatch({action: 'updateSettings', settings: {scrollStepSize: 120}}, senderFor(12));
            expect(stored()).toMatchObject({scrollStepSize: 120});
            expect(broadcasts()[0]).toMatchObject({scrollStepSize: 120});
        });

        it('applies a snippets-scoped update to the live config without persisting it', () => {
            const {chrome, dispatch} = bootstrap();
            const {kept, sendResponse} = dispatch({
                action: 'updateSettings',
                needResponse: true,
                scope: 'snippets',
                settings: {focusAfterClosed: 'left'},
            }, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({error: ''});
            expect(kept).toBe(false);
            expect(chrome.storage.local.set).not.toHaveBeenCalled();
        });

        it('configures the user script world when advanced mode is switched on', () => {
            const {chrome, dispatch} = bootstrap();
            const {kept} = dispatch({
                action: 'updateSettings',
                needResponse: true,
                settings: {showAdvanced: true, snippets: 'api.mapkey("x", "y", () => {});'},
            }, senderFor(12));
            expect(chrome.userScripts.configureWorld).toHaveBeenCalled();
            expect(chrome.userScripts.register).toHaveBeenCalledWith(
                [expect.objectContaining({id: 'settingsSnippets', allFrames: true})], expect.any(Function));
            expect(kept).toBe(true);
        });

        it('explains why advanced mode is unavailable without the userScripts API', () => {
            const chromeMock = createChromeMock({tabs: []});
            delete chromeMock.userScripts;
            global.chrome = chromeMock;
            start(createBrowserStub());
            const sendResponse = jest.fn();
            chromeMock.runtime.onMessage.listeners[0](
                {action: 'updateSettings', needResponse: true, settings: {showAdvanced: true}},
                senderFor(12), sendResponse);
            expect(sendResponse).toHaveBeenCalledWith({error: expect.stringContaining('Developer mode')});
        });

        it('unregisters the snippets user script when advanced mode is off', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.getScripts = jest.fn((filter, cb) => cb([{id: 'settingsSnippets', js: [{code: 'old'}]}]));
            dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
            expect(chrome.userScripts.unregister).toHaveBeenCalledWith(
                {ids: ['settingsSnippets']}, expect.any(Function));
        });

        it('replaces the snippets user script when the code changed', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.getScripts = jest.fn((filter, cb) => cb([{id: 'settingsSnippets', js: [{code: 'stale'}]}]));
            dispatch({
                action: 'updateSettings',
                needResponse: true,
                settings: {showAdvanced: true, snippets: 'fresh'},
            }, senderFor(12));
            expect(chrome.userScripts.unregister).toHaveBeenCalled();
            expect(chrome.userScripts.register).toHaveBeenCalled();
        });

        it('loads settings from a local file and reports success', async () => {
            mockFetchText('api.mapkey("a", "b", () => {});');
            const {dispatch, stored} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'loadSettingsFromUrl', needResponse: true, url: 'file:///home/me/sk.js'},
                senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({
                status: 'Succeeded',
                snippets: 'api.mapkey("a", "b", () => {});',
            });
            expect(stored()).toMatchObject({
                localPath: 'file:///home/me/sk.js',
                snippets: 'api.mapkey("a", "b", () => {});',
            });
        });

        it('reports failure when the settings file cannot be read', async () => {
            mockFetchFailure();
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'loadSettingsFromUrl', needResponse: true, url: 'file:///home/me/sk.js'},
                senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({status: 'Failed', error: 'offline'});
        });

        it.each([
            'https://conf.example/sk.js',
            'http://conf.example/sk.js',
            'ftp://conf.example/sk.js',
            'data:text/plain,api.mapkey()',
        ])('refuses to load settings from %s', async (url) => {
            mockFetchText('api.mapkey("a", "b", () => {});');
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'loadSettingsFromUrl', needResponse: true, url},
                senderFor(12));
            await flushPromises();
            expect(global.fetch).not.toHaveBeenCalled();
            expect(sendResponse).toHaveBeenCalledWith({
                status: 'Failed',
                error: expect.stringContaining('local file'),
            });
        });


    });

    describe('input history', () => {
        it('prepends a new entry, most recent first', () => {
            const {dispatch, stored} = bootstrap({browser: {settings: {findHistory: ['old']}}});
            const {sendResponse} = dispatch(
                runtimeMessage('updateInputHistory', {find: 'new'}, true), senderFor(12));
            expect(stored()).toMatchObject({findHistory: ['new', 'old']});
            expect(sendResponse).toHaveBeenCalledWith({history: ['new', 'old']});
        });

        it('de-duplicates an entry that is already in the history', () => {
            const {dispatch, stored} = bootstrap({browser: {settings: {findHistory: ['a', 'b']}}});
            dispatch(runtimeMessage('updateInputHistory', {find: 'b'}), senderFor(12));
            expect(stored()).toMatchObject({findHistory: ['b', 'a']});
        });

        it('caps the history at 50 entries', () => {
            const long = Array.from({length: 50}, (_, i) => `e${i}`);
            const {dispatch, stored} = bootstrap({browser: {settings: {findHistory: long}}});
            dispatch(runtimeMessage('updateInputHistory', {find: 'newest'}), senderFor(12));
            const saved = stored().findHistory;
            expect(saved).toHaveLength(50);
            expect(saved[0]).toBe('newest');
            expect(saved).not.toContain('e49');
        });

        it('replaces the whole history when handed an array', () => {
            const {dispatch, stored} = bootstrap({browser: {settings: {cmdHistory: ['a']}}});
            dispatch(runtimeMessage('updateInputHistory', {cmd: ['x', 'y']}), senderFor(12));
            expect(stored()).toMatchObject({cmdHistory: ['x', 'y']});
        });

        it('ignores blank and placeholder entries', () => {
            const {chrome, dispatch} = bootstrap({browser: {settings: {findHistory: ['a']}}});
            dispatch(runtimeMessage('updateInputHistory', {find: '   '}, true), senderFor(12));
            dispatch(runtimeMessage('updateInputHistory', {find: '.'}, true), senderFor(12));
            expect(chrome.storage.local.set).not.toHaveBeenCalled();
        });
    });

    describe('omnibar data sources', () => {
        it('flattens recently closed windows and tabs', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.sessions.getRecentlyClosed = jest.fn((filter, cb) => cb([
                {window: {tabs: [{url: 'https://w1.example/', title: 'W1'}, {url: 'https://w2.example/', title: 'W2'}]}},
                {tab: {url: 'https://t1.example/', title: 'T1'}},
            ]));
            const {sendResponse} = dispatch({action: 'getRecentlyClosed', needResponse: true}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].urls.map((u) => u.url)).toEqual([
                'https://w1.example/', 'https://w2.example/', 'https://t1.example/',
            ]);
        });

        it('filters recently closed entries by query', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.sessions.getRecentlyClosed = jest.fn((filter, cb) => cb([
                {tab: {url: 'https://keep.example/', title: 'Keep'}},
                {tab: {url: 'https://drop.example/', title: 'Drop'}},
            ]));
            const {sendResponse} = dispatch({action: 'getRecentlyClosed', needResponse: true, query: 'keep'}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].urls.map((u) => u.url)).toEqual(['https://keep.example/']);
        });

        it('returns the top sites', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.topSites.get = jest.fn((cb) => cb([{url: 'https://top.example/', title: 'Top'}]));
            const {sendResponse} = dispatch({action: 'getTopSites', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({urls: [{url: 'https://top.example/', title: 'Top'}]});
        });

        it('returns no top sites when the API is unavailable', () => {
            const chromeMock = createChromeMock({tabs: []});
            delete chromeMock.topSites;
            global.chrome = chromeMock;
            start(createBrowserStub());
            const sendResponse = jest.fn();
            chromeMock.runtime.onMessage.listeners[0](
                {action: 'getTopSites', needResponse: true}, senderFor(12), sendResponse);
            expect(sendResponse).toHaveBeenCalledWith({urls: []});
        });

        it('tops bookmarks up with history when there is room', () => {
            const {chrome, browser, dispatch} = bootstrap();
            chrome.bookmarks.search = jest.fn((q, cb) => cb([{url: 'https://bm.example/', title: 'BM'}]));
            browser.getLatestHistoryItem = jest.fn((text, maxResults, cb) => cb([
                {url: 'https://h1.example/', title: 'H1', visitCount: 1},
                {url: 'https://h2.example/', title: 'H2', visitCount: 9},
            ]));
            const {sendResponse} = dispatch({action: 'getAllURLs', needResponse: true, maxResults: 10}, senderFor(12));
            // history is appended after bookmarks, sorted by visit count
            expect(sendResponse.mock.calls[0][0].urls.map((u) => u.url)).toEqual([
                'https://bm.example/', 'https://h2.example/', 'https://h1.example/',
            ]);
        });

        it('skips history entirely when bookmarks already fill the quota', () => {
            const {chrome, browser, dispatch} = bootstrap();
            chrome.bookmarks.search = jest.fn((q, cb) => cb([
                {url: 'https://1.example/', title: '1'},
                {url: 'https://2.example/', title: '2'},
            ]));
            const {sendResponse} = dispatch({action: 'getAllURLs', needResponse: true, maxResults: 1}, senderFor(12));
            expect(browser.getLatestHistoryItem).not.toHaveBeenCalled();
            expect(sendResponse.mock.calls[0][0].urls).toHaveLength(1);
        });

        it('returns history entries, optionally by most used', () => {
            const {browser, dispatch} = bootstrap();
            browser.getLatestHistoryItem = jest.fn((text, maxResults, cb) => cb([
                {url: 'https://a/', visitCount: 2}, {url: 'https://b/', visitCount: 7},
            ]));
            const {sendResponse} = dispatch(
                {action: 'getHistory', needResponse: true, sortByMostUsed: true}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].history.map((h) => h.url)).toEqual(['https://b/', 'https://a/']);
        });

        it('records urls into browser history', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'addHistories', history: ['https://x/', 'https://y/']}, senderFor(12));
            expect(chrome.history.addUrl).toHaveBeenCalledWith({url: 'https://x/'});
            expect(chrome.history.addUrl).toHaveBeenCalledWith({url: 'https://y/'});
        });

        it('lists tabs filtered by title or url', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'getTabs', needResponse: true, filter: 'a.example', tabsThreshold: 99}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].tabs.map((t) => t.id)).toEqual([11]);
        });

        it('drops the current tab and orders by recent use past the threshold', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.state.tabs = [
                {id: 11, index: 0, windowId: 1, url: 'https://a/', title: 'A', lastAccessed: 100},
                {id: 12, index: 1, windowId: 1, url: 'https://b/', title: 'B', lastAccessed: 300},
                {id: 13, index: 2, windowId: 1, url: 'https://c/', title: 'C', lastAccessed: 200},
                {id: 21, index: 0, windowId: 2, url: 'https://d/', title: 'D'},
            ];
            const {sendResponse} = dispatch({action: 'getTabs', needResponse: true, tabsThreshold: 1}, senderFor(12));
            const ids = sendResponse.mock.calls[0][0].tabs.map((t) => t.id);
            // the sender tab drops out, the rest sort newest-first with
            // never-accessed tabs pushed to the end
            expect(ids).toEqual([13, 11, 21]);
        });

        /*
         * A tab that has just been created holds its destination in `pendingUrl` and
         * has no `url` at all, so it is left out of the lists a person picks a tab
         * from -- but a caller looking for the tab it opened a moment ago has to be
         * able to see it, or a slow site alone decides whether that tab was found.
         */
        it('hides a tab that has not committed its navigation', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.state.tabs = [
                {id: 11, index: 0, windowId: 1, url: 'https://a/', title: 'A'},
                {id: 12, index: 1, windowId: 1, url: '', pendingUrl: 'https://slow/', title: ''},
            ];
            const {sendResponse} = dispatch({action: 'getTabs', needResponse: true}, senderFor(11));
            expect(sendResponse.mock.calls[0][0].tabs.map((t) => t.id)).toEqual([11]);
        });


        it('leaves out a tab with no address at all', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.state.tabs = [
                {id: 11, index: 0, windowId: 1, url: 'https://a/', title: 'A'},
                {id: 12, index: 1, windowId: 1, title: ''},
            ];
            const {sendResponse} = dispatch(
                {action: 'getTabs', needResponse: true, includeLoading: true}, senderFor(11));
            expect(sendResponse.mock.calls[0][0].tabs.map((t) => t.id)).toEqual([11]);
        });
    });

    describe('tab groups', () => {
        it('creates a group from the sender tab and titles it', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'createTabGroup', title: 'Work', color: 'blue'}, senderFor(12));
            expect(chrome.tabs.group).toHaveBeenCalledWith(
                {tabIds: [12], groupId: undefined}, expect.any(Function));
            expect(chrome.tabGroups.update).toHaveBeenCalledWith(
                77, {title: 'Work', color: 'blue'}, expect.any(Function));
        });

        it('groups the tabs it was given and answers with the group', () => {
            const {chrome, dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'createTabGroup', tabIds: [11, 13], title: 'Docs', needResponse: true},
                senderFor(12));
            expect(chrome.tabs.group).toHaveBeenCalledWith(
                {tabIds: [11, 13], groupId: undefined}, expect.any(Function));
            expect(sendResponse).toHaveBeenCalledWith({groupId: 77, tabIds: [11, 13]});
        });

        it('falls back to the sender tab when the id list is empty', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'createTabGroup', tabIds: []}, senderFor(12));
            expect(chrome.tabs.group).toHaveBeenCalledWith(
                {tabIds: [12], groupId: undefined}, expect.any(Function));
        });

        /*
         * Reported, not thrown: a throw in the background reaches the caller as a
         * timeout it can neither explain nor act on.
         */
        it('reports a browser that cannot group tabs', () => {
            const {chrome, dispatch} = bootstrap();
            delete chrome.tabGroups;
            const {sendResponse} = dispatch(
                {action: 'createTabGroup', tabIds: [11], needResponse: true}, senderFor(12));
            expect(chrome.tabs.group).not.toHaveBeenCalled();
            expect(sendResponse.mock.calls[0][0].error).toMatch(/not supported/);
        });

        it('reports a group the browser refused to create', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.group = jest.fn((props, cb) => {
                chrome.runtime.lastError = {message: 'Tabs cannot be edited right now'};
                cb(undefined);
            });
            const {sendResponse} = dispatch(
                {action: 'createTabGroup', tabIds: [11], needResponse: true}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].error).toMatch(/cannot be edited/);
            expect(chrome.tabGroups.update).not.toHaveBeenCalled();
            delete chrome.runtime.lastError;
        });

        it('does not touch the group when no title or color is given', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'createTabGroup', groupId: 5}, senderFor(12));
            expect(chrome.tabGroups.update).not.toHaveBeenCalled();
        });

        it('ungroups and collapses', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'ungroupTab'}, senderFor(12));
            expect(chrome.tabs.ungroup).toHaveBeenCalledWith([12]);

            dispatch({action: 'collapseGroup', groupId: 3, collapsed: true}, senderFor(12));
            expect(chrome.tabGroups.update).toHaveBeenCalledWith(3, {collapsed: true});
        });

        it('attaches each group\'s tabs and marks the active group', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabGroups.query = jest.fn((info, cb) => cb([{id: 7}, {id: 8}, {id: 9, hermit: true}]));
            chrome.state.tabs = [
                {id: 11, index: 0, windowId: 1, url: 'https://a/', title: 'A', groupId: 7, active: false},
                {id: 12, index: 1, windowId: 1, url: 'https://b/', title: 'B', groupId: 7, active: true},
                {id: 13, index: 2, windowId: 1, url: 'https://c/', title: 'C', groupId: -1, active: false},
            ];
            const {sendResponse} = dispatch({action: 'getTabGroups', needResponse: true}, senderFor(12));
            const groups = sendResponse.mock.calls[0][0].groups;
            expect(groups.map((g) => g.id)).toEqual([7, 8]); // hermit group filtered out
            expect(groups[0].tabs.map((t) => t.id)).toEqual([11, 12]);
            expect(groups[0].active).toBe(true);
            expect(groups[1].tabs).toEqual([]);
        });
    });

    describe('closing tabs', () => {
        it('closes a run of tabs starting at the sender', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeTab', repeats: 2}, senderFor(11));
            expect(chrome.tabs.remove).toHaveBeenCalledWith([11, 12], expect.any(Function));
        });

        it('rounds the run back when it would overflow the window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeTab', repeats: 2}, senderFor(13));
            expect(chrome.tabs.remove).toHaveBeenCalledWith([12, 13], expect.any(Function));
        });

        it('focuses the tab to the left after closing when configured to', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'updateSettings', scope: 'snippets', settings: {focusAfterClosed: 'left'}}, {});
            dispatch({action: 'closeTab', repeats: 1}, senderFor(12));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('falls back to the previously visited tab after closing when configured to', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.onActivated.fire({tabId: 11, windowId: 1});
            chrome.tabs.onActivated.fire({tabId: 12, windowId: 1});
            dispatch({action: 'updateSettings', scope: 'snippets', settings: {focusAfterClosed: 'last'}}, {});
            chrome.tabs.update.mockClear();
            dispatch({action: 'closeTab', repeats: 1}, senderFor(12));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('closes tabs to the left and to the right of the sender', () => {
            let boot = bootstrap();
            boot.dispatch({action: 'closeTabLeft', repeats: 1}, senderFor(12));
            expect(boot.chrome.tabs.remove).toHaveBeenCalledWith([11]);

            boot = bootstrap();
            boot.dispatch({action: 'closeTabRight', repeats: 1}, senderFor(12));
            expect(boot.chrome.tabs.remove).toHaveBeenCalledWith([13]);
        });

        it('closes every tab to one side of the sender', () => {
            let boot = bootstrap();
            boot.dispatch({action: 'closeTabsToLeft'}, senderFor(13));
            expect(boot.chrome.tabs.remove).toHaveBeenCalledWith([11, 12]);

            boot = bootstrap();
            boot.dispatch({action: 'closeTabsToRight'}, senderFor(11));
            expect(boot.chrome.tabs.remove).toHaveBeenCalledWith([12, 13]);
        });

        it('keeps only the sender tab and pinned tabs', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'tabOnly'}, senderFor(12));
            // 13 is pinned, 12 is the sender, so only 11 goes
            expect(chrome.tabs.remove).toHaveBeenCalledWith([11]);
        });

        it('closes the audible tab', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.state.tabs = [{id: 31, index: 0, windowId: 1, url: 'https://noisy/', audible: true}];
            dispatch({action: 'closeAudibleTab'}, senderFor(12));
            expect(chrome.tabs.remove).toHaveBeenCalledWith(31);
        });

        it('reloads a run of tabs, optionally bypassing the cache', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'reloadTab', repeats: 2, nocache: true}, senderFor(11));
            expect(chrome.tabs.reload).toHaveBeenCalledWith(11, {bypassCache: true});
            expect(chrome.tabs.reload).toHaveBeenCalledWith(12, {bypassCache: true});
        });
    });

    describe('single tab actions', () => {
        it('toggles the mute state of the sender tab', () => {
            const {chrome, dispatch} = bootstrap();
            const sender = {...senderFor(12), tab: {...TABS[1], mutedInfo: {muted: false}}};
            dispatch({action: 'muteTab'}, sender);
            expect(chrome.tabs.update).toHaveBeenCalledWith(12, {muted: true});
        });

        it('duplicates a tab and can keep focus on the original', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'duplicateTab', active: false}, senderFor(12));
            expect(chrome.tabs.duplicate).toHaveBeenCalledWith(12, expect.any(Function));
            expect(chrome.tabs.update).toHaveBeenCalledWith(12, {active: true});
        });

        it('restores the last session on chrome-likes', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLast'}, senderFor(12));
            expect(chrome.sessions.restore).toHaveBeenCalled();
        });

        it('moves a tab within its window, clamped to the ends', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'moveTab', step: 1, repeats: 1}, senderFor(11));
            expect(chrome.tabs.move).toHaveBeenCalledWith(11, {index: 1});

            chrome.tabs.move.mockClear();
            dispatch({action: 'moveTab', step: -1, repeats: 5}, senderFor(11));
            expect(chrome.tabs.move).toHaveBeenCalledWith(11, {index: 0});
        });

        it('zooms relative to the current factor', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.getZoom = jest.fn((id, cb) => cb(1.2));
            dispatch({action: 'setZoom', zoomFactor: 0.1, repeats: 2}, senderFor(12));
            expect(chrome.tabs.setZoom).toHaveBeenCalledWith(12, expect.closeTo(1.4));
        });

        it('resets to the default zoom when the factor is zero', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.tabs.getZoomSettings = jest.fn((id, cb) => cb({defaultZoomFactor: 1.5}));
            dispatch({action: 'setZoom', zoomFactor: 0, repeats: 3}, senderFor(12));
            expect(chrome.tabs.setZoom).toHaveBeenCalledWith(12, 1.5);
        });

        it('cycles focus through the frames of a tab', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.scripting.executeScript = jest.fn((injection, cb) =>
                cb([{result: 'f1'}, {result: 'f2'}, {result: 0}]));
            dispatch({action: 'nextFrame', frameId: 'f1'}, senderFor(12));
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, {subject: 'focusFrame', frameId: 'f2'}, undefined);
        });

        it('wraps back to the first frame from the last', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.scripting.executeScript = jest.fn((injection, cb) =>
                cb([{result: 'f1'}, {result: 'f2'}]));
            dispatch({action: 'nextFrame', frameId: 'f2'}, senderFor(12));
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, {subject: 'focusFrame', frameId: 'f1'}, undefined);
        });

        it('does nothing when the tab reports no frames', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'nextFrame', frameId: 'f1'}, senderFor(12));
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
        });
    });

    describe('windows', () => {
        it('groups the tabs of other windows for the picker', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getWindows', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({windows: [
                {id: '2', tabs: [{title: 'D', url: 'https://d.example/'}], isPreviousChoice: false},
            ]});
        });

        it('remembers the window the user picked last', () => {
            const {dispatch} = bootstrap();
            dispatch({action: 'moveToWindow', windowId: 2}, senderFor(12));
            const {sendResponse} = dispatch({action: 'getWindows', needResponse: true}, senderFor(12));
            expect(sendResponse.mock.calls[0][0].windows[0].isPreviousChoice).toBe(true);
        });

        it('detaches the tab into a brand new window for windowId -1', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'moveToWindow', windowId: -1}, senderFor(12));
            expect(chrome.windows.create).toHaveBeenCalledWith({tabId: 12});
        });

        it('moves the tab to an existing window and focuses it', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'moveToWindow', windowId: 2}, senderFor(12));
            expect(chrome.tabs.move).toHaveBeenCalledWith(12, {windowId: 2, index: -1}, expect.any(Function));
            expect(chrome.windows.update).toHaveBeenCalledWith(2, {focused: true}, expect.any(Function));
        });

        it('pulls every other window\'s tabs into the sender\'s window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'gatherWindows'}, senderFor(12));
            expect(chrome.tabs.move).toHaveBeenCalledWith(21, {windowId: 1, index: -1});
        });

        it('pulls the listed tabs into the sender\'s window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'gatherTabs', tabs: [{id: 21}]}, senderFor(12));
            expect(chrome.tabs.move).toHaveBeenCalledWith(21, {windowId: 1, index: -1});
        });

        it('closes every window on quit', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'quit'}, senderFor(12));
            expect(chrome.windows.remove).toHaveBeenCalledWith(1);
            expect(chrome.windows.remove).toHaveBeenCalledWith(2);
        });

        it('opens a url in an incognito window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openIncognito', url: 'https://secret/'}, senderFor(12));
            expect(chrome.windows.create).toHaveBeenCalledWith({url: 'https://secret/', incognito: true});
        });
    });

    describe('opening links', () => {
        it('refuses a javascript: url and warns the page', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'javascript:alert(1)', tab: {}}, senderFor(12));
            expect(chrome.tabs.create).not.toHaveBeenCalled();
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, expect.objectContaining({subject: 'showBanner'}), {frameId: 0});
        });

        it('prefixes a bare host with http://', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'example.com', tab: {tabbed: true, active: true}}, senderFor(12));
            expect(chrome.tabs.create).toHaveBeenCalledWith(
                expect.objectContaining({url: 'http://example.com'}), expect.any(Function));
        });

        it('navigates the current tab when not opening in a new tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'https://dest/', tab: {}}, senderFor(12));
            expect(chrome.tabs.update).toHaveBeenCalledWith(
                {url: 'https://dest/', pinned: false}, expect.any(Function));
        });

        it('opens right after the current tab by default, cascading for repeats', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'https://1/', tab: {tabbed: true}}, senderFor(11));
            dispatch({action: 'openLink', url: 'https://2/', tab: {tabbed: true}}, senderFor(11));
            expect(chrome.tabs.create.mock.calls[0][0].index).toBe(1);
            expect(chrome.tabs.create.mock.calls[1][0].index).toBe(2);
        });

        it.each([
            ['left', 1],
            ['right', 2],
            ['first', 0],
            ['last', undefined],
        ])('honours newTabPosition=%s', (position, index) => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'updateSettings', scope: 'snippets', settings: {newTabPosition: position}}, {});
            dispatch({action: 'openLink', url: 'https://dest/', tab: {tabbed: true}}, senderFor(12));
            expect(chrome.tabs.create.mock.calls[0][0].index).toBe(index);
        });

        it('queues a scroll position for the newly opened tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'https://dest/', tab: {tabbed: true}, scrollTop: 80}, senderFor(12));
            const created = chrome.tabs.create.mock.calls[0][0];
            expect(created.openerTabId).toBe(12);
            // the new tab picks the position up on its first url report
            dispatch({action: 'tabURLAccessed', url: 'https://dest/', title: 'D'},
                {tab: {id: 999, index: 3, active: true}, frameId: 0, url: 'https://dest/'});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                999, expect.objectContaining({subject: 'setScrollPos', scrollTop: 80}), {frameId: 0});
        });

        it('resolves the active tab when the request comes from the omnibar frame', () => {
            const {chrome, dispatch} = bootstrap();
            const omnibarSender = {
                tab: {id: 11, index: 0, windowId: 1, pinned: false},
                frameId: 3,
                url: 'chrome-extension://surfingkeyspages/frontend.html',
            };
            dispatch({action: 'openLink', url: 'https://dest/', tab: {tabbed: true}}, omnibarSender);
            // the active tab of the current window is 12 at index 1
            expect(chrome.tabs.create).toHaveBeenCalledWith(
                expect.objectContaining({openerTabId: 12, index: 2}), expect.any(Function));
        });

        it('drops a container id on non-Firefox browsers', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'https://dest/', tab: {tabbed: true, cookieStoreId: 'c1'}}, senderFor(12));
            expect(chrome.tabs.create.mock.calls[0][0].cookieStoreId).toBeUndefined();
        });

        it('keeps a container id on Firefox when it differs from the sender\'s', () => {
            const {chrome, dispatch} = bootstrap({browser: {name: 'Firefox'}});
            const sender = {...senderFor(12), tab: {...TABS[1], cookieStoreId: 'other'}};
            dispatch({action: 'openLink', url: 'https://dest/', tab: {cookieStoreId: 'c1'}}, sender);
            expect(chrome.tabs.create.mock.calls[0][0].cookieStoreId).toBe('c1');
        });

        it('opens the view-source url of the current tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'viewSource', tab: {tabbed: true}}, senderFor(12));
            expect(chrome.tabs.create).toHaveBeenCalledWith(
                expect.objectContaining({url: 'view-source:https://b.example/'}), expect.any(Function));
        });

        /*
         * Opening a link BESIDE the page it was hinted in. A split holds exactly two
         * tabs, and every outcome has to reach the user as a banner: nothing in the
         * page waits on this action, so doing nothing quietly is indistinguishable
         * from a mapping that is not there.
         */
        describe('split view', () => {
            // The browser feature behind both tabs.createSplit and create's
            // splitWithTabId. Absent from the mock, so a plain bootstrap() is a
            // browser without split view.
            const withSplitView = (opts = {}) => bootstrap({
                ...opts,
                beforeStart: (chrome) => {
                    chrome.tabs.createSplit = jest.fn((tabIds, cb) => cb && cb(5));
                },
            });

            const bannered = (chrome) => chrome.tabs.sendMessage.mock.calls
                .filter((c) => c[1] && c[1].subject === 'showBanner')
                .map((c) => c[1].message);

            it('opens the url split with the sender, focusing the new half', () => {
                const {chrome, dispatch} = withSplitView();
                dispatch({action: 'openSplitView', url: 'https://dest/', active: true}, senderFor(12));
                expect(chrome.tabs.create).toHaveBeenCalledWith({
                    url: 'https://dest/',
                    active: true,
                    openerTabId: 12,
                    splitWithTabId: 12,
                }, expect.any(Function));
            });

            it('leaves where the tab lands to the browser', () => {
                const {chrome, dispatch} = withSplitView();
                dispatch({action: 'updateSettings', scope: 'snippets', settings: {newTabPosition: 'first'}}, {});
                dispatch({action: 'openSplitView', url: 'https://dest/', active: true}, senderFor(12));
                // The halves of a split are adjacent by definition, so newTabPosition
                // has nothing to say about it.
                expect(chrome.tabs.create.mock.calls[0][0].index).toBeUndefined();
            });

            it('prefixes a bare host with http:// like any other opened link', () => {
                const {chrome, dispatch} = withSplitView();
                dispatch({action: 'openSplitView', url: 'example.com'}, senderFor(12));
                expect(chrome.tabs.create.mock.calls[0][0].url).toBe('http://example.com');
            });

            it('refuses a javascript: url and warns the page', () => {
                const {chrome, dispatch} = withSplitView();
                dispatch({action: 'openSplitView', url: 'javascript:alert(1)'}, senderFor(12));
                expect(chrome.tabs.create).not.toHaveBeenCalled();
                expect(bannered(chrome)).toEqual([expect.stringContaining('JavaScript URLs')]);
            });

            it('says so on a browser that cannot split tabs', () => {
                const {chrome, dispatch} = bootstrap();
                dispatch({action: 'openSplitView', url: 'https://dest/'}, senderFor(12));
                expect(chrome.tabs.create).not.toHaveBeenCalled();
                expect(bannered(chrome)).toEqual([expect.stringContaining('not supported')]);
            });

            it('reports a refusal from the browser rather than swallowing it', () => {
                // What a tab that is already half of a split may come back with: the
                // rule is the browser's, so the answer is passed on as it stands.
                const {chrome, dispatch} = withSplitView();
                chrome.tabs.create.mockImplementation((props, cb) => {
                    chrome.runtime.lastError = {message: 'Tab is already in a split view.'};
                    cb();
                    delete chrome.runtime.lastError;
                });
                dispatch({action: 'openSplitView', url: 'https://dest/'}, senderFor(12));
                expect(bannered(chrome)).toEqual([expect.stringContaining('already in a split view')]);
            });

            it('reports a createProperties field the browser rejects outright', () => {
                // An unknown createProperties key throws instead of being ignored, so
                // splitWithTabId can fail without ever reaching the callback.
                const {chrome, dispatch} = withSplitView();
                chrome.tabs.create.mockImplementation(() => {
                    throw new Error("Unexpected property: 'splitWithTabId'.");
                });
                dispatch({action: 'openSplitView', url: 'https://dest/'}, senderFor(12));
                expect(bannered(chrome)).toEqual([expect.stringContaining('splitWithTabId')]);
            });

            it('does nothing for a sender with no tab to split with', () => {
                const {chrome, dispatch} = withSplitView();
                // Nothing to split against, and no page to put a banner in either.
                dispatch({action: 'openSplitView', url: 'https://dest/'}, {});
                expect(chrome.tabs.create).not.toHaveBeenCalled();
                expect(bannered(chrome)).toEqual([]);
            });

            it('reports support with a full settings request', () => {
                const {dispatch} = withSplitView();
                const {sendResponse} = dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
                expect(sendResponse.mock.calls[0][0].settings.isSplitViewAvailable).toBe(true);
            });

            it('reports the absence of support the same way', () => {
                // A content script cannot see chrome.tabs, so this is the only way a
                // page learns whether the `sf` mapping should exist at all.
                const {dispatch} = bootstrap();
                const {sendResponse} = dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
                expect(sendResponse.mock.calls[0][0].settings.isSplitViewAvailable).toBe(false);
            });

            /*
             * Alt-Enter on a tab result: an OPEN tab joins the sender's in a split.
             * tabs.createSplit only takes adjacent tabs in one window with the same
             * pinned state and group, neither already split, so the tab is brought
             * there first.
             */
            describe('with an open tab', () => {
                const tab = (id, props) => ({id, index: 0, windowId: 1, pinned: false, groupId: -1, splitViewId: -1, ...props});
                // The sender's tab is 12; `others` are the tabs it may be split with.
                const withTabs = (base, ...others) => {
                    const ctx = withSplitView();
                    const tabs = [base, ...others];
                    ctx.chrome.tabs.get = jest.fn((id, cb) => cb(tabs.find((t) => t.id === id)));
                    ctx.chrome.tabs.unsplit = jest.fn((id, cb) => cb && cb());
                    return ctx;
                };
                const split = async (dispatch, tabId, active = true) => {
                    dispatch({action: 'splitWithTab', tabId, active}, senderFor(12));
                    await flushPromises();
                };

                it('splits a neighbouring tab without moving it, then focuses it', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 2}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.move).not.toHaveBeenCalled();
                    expect(chrome.tabs.createSplit).toHaveBeenCalledWith([12, 13], expect.any(Function));
                    expect(chrome.tabs.update).toHaveBeenCalledWith(13, {active: true}, expect.any(Function));
                });

                it('leaves the focus on the current tab when not active', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 2}));
                    await split(dispatch, 13, false);
                    expect(chrome.tabs.createSplit).toHaveBeenCalled();
                    expect(chrome.tabs.update).not.toHaveBeenCalled();
                });

                it('moves a tab from further left to just right of the current one', async () => {
                    // Moved tabs end up AT the index given, so the current tab's own.
                    const {chrome, dispatch} = withTabs(tab(12, {index: 3}), tab(13, {index: 0}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.move).toHaveBeenCalledWith(13, {windowId: 1, index: 3}, expect.any(Function));
                });

                it('moves a tab from further right to just right of the current one', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 5}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.move).toHaveBeenCalledWith(13, {windowId: 1, index: 2}, expect.any(Function));
                });

                it('brings a tab over from another window', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(21, {index: 2, windowId: 2}));
                    await split(dispatch, 21);
                    expect(chrome.tabs.move).toHaveBeenCalledWith(21, {windowId: 1, index: 2}, expect.any(Function));
                });

                it('takes a tab out of its own split first', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 2, splitViewId: 4}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.unsplit).toHaveBeenCalledWith(4, expect.any(Function));
                    expect(chrome.tabs.createSplit).toHaveBeenCalled();
                });

                it('pins or unpins the tab like the current one', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 2, pinned: true}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.update).toHaveBeenCalledWith(13, {pinned: false}, expect.any(Function));
                });

                it("puts the tab in the current one's group", async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1, groupId: 8}), tab(13, {index: 2}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.group).toHaveBeenCalledWith({groupId: 8, tabIds: 13}, expect.any(Function));
                });

                it('takes the tab out of a group the current one is not in', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}), tab(13, {index: 2, groupId: 8}));
                    await split(dispatch, 13);
                    expect(chrome.tabs.ungroup).toHaveBeenCalledWith(13, expect.any(Function));
                });

                it('reports a refusal from the browser', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1, splitViewId: 3}), tab(13, {index: 2}));
                    chrome.tabs.createSplit.mockImplementation((ids, cb) => {
                        chrome.runtime.lastError = {message: 'Tab is already in a split view.'};
                        cb();
                        chrome.runtime.lastError = undefined;
                    });
                    await split(dispatch, 13);
                    expect(bannered(chrome)).toEqual([expect.stringContaining('already in a split view')]);
                });

                it('says so for the current tab itself', async () => {
                    const {chrome, dispatch} = withTabs(tab(12, {index: 1}));
                    await split(dispatch, 12);
                    expect(chrome.tabs.createSplit).not.toHaveBeenCalled();
                    expect(bannered(chrome)).toEqual([expect.stringContaining('already the current tab')]);
                });

                it('says so on a browser that cannot split tabs', async () => {
                    const {chrome, dispatch} = bootstrap();
                    dispatch({action: 'splitWithTab', tabId: 13, active: true}, senderFor(12));
                    await flushPromises();
                    expect(bannered(chrome)).toEqual([expect.stringContaining('not supported')]);
                });
            });
        });

    });

    describe('bookmarks', () => {
        it('flattens the folder tree into paths', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.getTree = jest.fn((cb) => cb([{
                id: '0', title: '', children: [
                    {id: '1', title: 'Bar', children: [{id: '3', title: 'Sub', children: []}]},
                    {id: '2', title: 'A link', url: 'https://x/'},
                ],
            }]));
            const {sendResponse} = dispatch({action: 'getBookmarkFolders', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({folders: [
                {id: '1', title: '/Bar/'},
                {id: '3', title: '/Bar/Sub/'},
            ]});
        });

        it('replaces an existing bookmark, creating intermediate folders', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.search = jest.fn((q, cb) => cb([{id: 'old'}]));
            const {sendResponse} = dispatch({
                action: 'createBookmark',
                needResponse: true,
                page: {url: 'https://x/', title: 'X', folder: '1', path: ['New']},
            }, senderFor(12));
            expect(chrome.bookmarks.remove).toHaveBeenCalledWith('old');
            expect(chrome.bookmarks.create).toHaveBeenCalledWith(
                {parentId: '1', title: 'New'}, expect.any(Function));
            expect(chrome.bookmarks.create).toHaveBeenCalledWith(
                {parentId: 'new', title: 'X', url: 'https://x/'}, expect.any(Function));
            expect(sendResponse).toHaveBeenCalledWith({bookmark: expect.objectContaining({title: 'X'})});
        });

        it('lists the children of a folder, filtered by query', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.getSubTree = jest.fn((id, cb) => cb([{id, children: [
                {title: 'Keep me', url: 'https://keep/'},
                {title: 'Nope', url: 'https://nope/'},
            ]}]));
            const {sendResponse} = dispatch(
                {action: 'getBookmarks', needResponse: true, parentId: '1', query: 'keep'}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({bookmarks: [{title: 'Keep me', url: 'https://keep/'}]});
        });

        it('searches bookmarks when given a query and no folder', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.search = jest.fn((q, cb) => cb([
                {title: 'Match', url: 'https://m/'},
                {title: 'Other', url: 'https://o/'},
            ]));
            const {sendResponse} = dispatch({action: 'getBookmarks', needResponse: true, query: 'match'}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({bookmarks: [{title: 'Match', url: 'https://m/'}]});
        });

        it('returns the whole tree when there is no query', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.getTree = jest.fn((cb) => cb([{children: [{title: 'Bar'}]}]));
            const {sendResponse} = dispatch({action: 'getBookmarks', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({bookmarks: [{title: 'Bar'}]});
        });

        it('removes and reads back the bookmark for the current tab', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.bookmarks.search = jest.fn((q, cb) => cb([{id: 'b1', url: q.url}]));
            dispatch({action: 'removeBookmark'}, senderFor(12));
            expect(chrome.bookmarks.remove).toHaveBeenCalledWith('b1');

            const {sendResponse} = dispatch({action: 'getBookmark', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({bookmarks: [{id: 'b1', url: 'https://b.example/'}]});
        });
    });

    describe('sessions', () => {
        it('saves the urls of every window, skipping new tab pages', () => {
            const {chrome, dispatch, stored} = bootstrap({browser: {settings: {sessions: {}}}});
            chrome.state.tabs = [
                {id: 1, index: 0, windowId: 1, url: 'https://keep/'},
                {id: 2, index: 1, windowId: 1, url: 'chrome://newtab/'},
                {id: 3, index: 0, windowId: 2, url: 'https://other/'},
            ];
            dispatch({action: 'createSession', name: 'work'}, senderFor(12));
            expect(stored()).toMatchObject({
                sessions: {work: {tabs: [['https://keep/'], ['https://other/']]}},
            });
        });

        it('quits after saving when asked to', () => {
            const {chrome, dispatch} = bootstrap({browser: {settings: {sessions: {}}}});
            dispatch({action: 'createSession', name: 'work', quitAfterSaved: true}, senderFor(12));
            expect(chrome.windows.remove).toHaveBeenCalled();
        });

        it('reopens the first window in place and the rest in new windows', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {sessions: {work: {tabs: [['https://1/'], ['https://2/']]}}}},
            });
            dispatch({action: 'openSession', name: 'work'}, senderFor(12));
            expect(chrome.tabs.create).toHaveBeenCalledWith({url: 'https://1/', active: false, pinned: false});
            expect(chrome.windows.create).toHaveBeenCalled();
            expect(chrome.tabs.create).toHaveBeenCalledWith(
                {windowId: 2, url: 'https://2/', active: false, pinned: false});
        });

        it('ignores an unknown session name', () => {
            const {chrome, dispatch} = bootstrap({browser: {settings: {sessions: {}}}});
            dispatch({action: 'openSession', name: 'nope'}, senderFor(12));
            expect(chrome.tabs.create).not.toHaveBeenCalled();
        });

        it('deletes a session', () => {
            const {dispatch, stored} = bootstrap({
                browser: {settings: {sessions: {a: {tabs: []}, b: {tabs: []}}}},
            });
            dispatch({action: 'deleteSession', name: 'a'}, senderFor(12));
            expect(stored().sessions).toEqual({b: {tabs: []}});
        });
    });

    describe('downloads', () => {
        it('starts a download', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'download', url: 'https://f/x.zip', filename: 'x.zip', saveAs: true}, senderFor(12));
            expect(chrome.downloads.download).toHaveBeenCalledWith(
                {url: 'https://f/x.zip', filename: 'x.zip', saveAs: true});
        });

        it('lists downloads', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.downloads.search = jest.fn((q, cb) => cb([{id: 1}]));
            const {sendResponse} = dispatch({action: 'getDownloads', needResponse: true, query: {}}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({downloads: [{id: 1}]});
        });

        it('hides the shelf by toggling it off and on', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeDownloadsShelf'}, senderFor(12));
            expect(chrome.downloads.setShelfEnabled.mock.calls).toEqual([[false], [true]]);
        });

        it('erases the download history when asked', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeDownloadsShelf', clearHistory: true}, senderFor(12));
            expect(chrome.downloads.erase).toHaveBeenCalledWith({urlRegex: '.*'});
            expect(chrome.downloads.setShelfEnabled).not.toHaveBeenCalled();
        });
    });

    describe('local data', () => {
        it('writes an object and broadcasts the change', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'localData', data: {lastKeys: ['g', 'g']}}, senderFor(12));
            expect(chrome.storage.local.set).toHaveBeenCalledWith(
                {lastKeys: ['g', 'g']}, expect.any(Function));
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                11, {subject: 'settingsUpdated', settings: {lastKeys: ['g', 'g']}}, undefined);
        });

        it('reads keys back out', () => {
            const {chrome, dispatch} = bootstrap({chrome: {storage: {local: {lastKeys: ['x']}}}});
            const {sendResponse} = dispatch({action: 'localData', needResponse: true, data: 'lastKeys'}, senderFor(12));
            expect(chrome.storage.local.get).toHaveBeenCalledWith('lastKeys', expect.any(Function));
            expect(sendResponse).toHaveBeenCalledWith({data: {lastKeys: ['x']}});
        });
    });

    describe('removeURL', () => {
        it('removes a bookmark', () => {
            const {chrome, dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'removeURL', needResponse: true, uid: 'Bb1'}, senderFor(12));
            expect(chrome.bookmarks.remove).toHaveBeenCalledWith('b1', expect.any(Function));
            expect(sendResponse).toHaveBeenCalledWith({response: 'Done'});
        });

        it('removes a history entry', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'removeURL', needResponse: true, uid: 'Hhttps://x/'}, senderFor(12));
            expect(chrome.history.deleteUrl).toHaveBeenCalledWith({url: 'https://x/'}, expect.any(Function));
        });

        it('closes a tab after focusing its window', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'removeURL', needResponse: true, uid: 'T2:21'}, senderFor(12));
            expect(chrome.windows.update).toHaveBeenCalledWith(2, {focused: true}, expect.any(Function));
            expect(chrome.tabs.remove).toHaveBeenCalledWith(21, expect.any(Function));
        });

        it('waits for every entry before responding', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'removeURL', needResponse: true, uid: ['Bb1', 'Bb2']}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledTimes(1);
            expect(sendResponse).toHaveBeenCalledWith({response: 'Done'});
        });
    });

    describe('page capture and history pruning', () => {
        it('captures the visible tab', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'captureVisibleTab', needResponse: true}, senderFor(12));
            expect(sendResponse).toHaveBeenCalledWith({dataUrl: 'data:image/png;base64,AAA'});
        });

        it('reports the captured image size', async () => {
            mockFetchText('img');
            global.createImageBitmap = jest.fn(() => Promise.resolve({width: 800, height: 600}));
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'getCaptureSize', needResponse: true}, senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({width: 800, height: 600});
        });

        it('deletes history older than the given age', () => {
            const {chrome, dispatch} = bootstrap();
            const before = new Date().getTime();
            dispatch({action: 'deleteHistoryOlderThan', days: 1, hours: 2}, senderFor(12));
            const range = chrome.history.deleteRange.mock.calls[0][0];
            expect(range.startTime).toBe(0);
            expect(range.endTime).toBeLessThanOrEqual(before - (86400 + 7200) * 1000 + 1000);
        });
    });

    describe('http requests', () => {
        it.each([
            'file:///etc/passwd',
            'chrome://settings/',
            'javascript:alert(1)',
        ])('refuses to fetch %s', async (url) => {
            mockFetchText('secret');
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'request', needResponse: true, url}, senderFor(12));
            await flushPromises();
            expect(global.fetch).not.toHaveBeenCalled();
            expect(sendResponse).toHaveBeenCalledWith({error: expect.stringContaining('http')});
        });

        it('returns the decoded response body', async () => {
            mockFetchText('hello');
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'request', needResponse: true, url: 'https://api.example/'}, senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({text: 'hello'});
        });

        it('POSTs when data is supplied', async () => {
            const fetchMock = mockFetchText('ok');
            const {dispatch} = bootstrap();
            dispatch({action: 'request', needResponse: true, url: 'https://api.example/', data: 'body'},
                senderFor(12));
            await flushPromises();
            expect(fetchMock).toHaveBeenCalledWith('https://api.example/',
                expect.objectContaining({method: 'POST', body: 'body'}));
        });

        it('reports a transport error back to the caller', async () => {
            mockFetchFailure(new Error('boom'));
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'request', needResponse: true, url: 'https://api.example/'}, senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({error: 'Error: boom'});
        });

        it('falls back to an empty image when the fetch fails', async () => {
            mockFetchFailure();
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'requestImage', needResponse: true, url: 'https://img.example/x.png'}, senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({text: ''});
        });
    });

    describe('text to speech', () => {
        it('speaks the content and answers on the start event', () => {
            const {chrome, dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'read', needResponse: true, content: 'hello'}, senderFor(12));
            expect(chrome.tts.speak).toHaveBeenCalledWith('hello', expect.objectContaining({
                onEvent: expect.any(Function),
            }));

            const {onEvent} = chrome.tts.speak.mock.calls[0][1];
            onEvent({type: 'start'});
            expect(sendResponse).toHaveBeenCalledWith({ttsEvent: {type: 'start'}});
        });

        it('pushes later tts events to the tab instead of the port', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'read', needResponse: true, content: 'hello'}, senderFor(12));
            const {onEvent} = chrome.tts.speak.mock.calls[0][1];
            onEvent({type: 'end'});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, {subject: 'onTtsEvent', ttsEvent: {type: 'end'}}, undefined);
        });

        it('stops reading', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'stopReading'}, senderFor(12));
            expect(chrome.tts.stop).toHaveBeenCalled();
        });
    });

    describe('clipboard', () => {
        it('writes text through the async clipboard API on Firefox/Chrome and reports success', async () => {
            const writeText = jest.fn().mockResolvedValue();
            Object.defineProperty(global.navigator, 'clipboard', {value: {writeText}, configurable: true});
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'writeClipboard', needResponse: true, text: 'copied'}, senderFor(12));
            await flushPromises();
            expect(writeText).toHaveBeenCalledWith('copied');
            expect(sendResponse).toHaveBeenCalledWith({});
        });

        it('reports the reason navigator.clipboard.writeText rejected', async () => {
            const writeText = jest.fn().mockRejectedValue(new Error('document is not focused'));
            Object.defineProperty(global.navigator, 'clipboard', {value: {writeText}, configurable: true});
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'writeClipboard', needResponse: true, text: 'copied'}, senderFor(12));
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({error: 'document is not focused'});
        });

    });

    describe('toolbar icon', () => {
        it.each([
            ['disabled', 'icons/48-x.png'],
            ['lurking', 'icons/48-l.png'],
            ['enabled', 'icons/48.png'],
        ])('uses the %s icon', (status, path) => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'setSurfingkeysIcon', status}, senderFor(12));
            expect(chrome.action.setIcon).toHaveBeenCalledWith({path, tabId: 12});
        });

        it('uses the MV2 browserAction API when not running MV3', () => {
            const {chrome, dispatch} = bootstrap({chrome: {manifestVersion: 2}});
            dispatch({action: 'setSurfingkeysIcon', status: 'enabled'}, senderFor(12));
            expect(chrome.browserAction.setIcon).toHaveBeenCalledWith(
                {path: 'icons/48.png', tabId: 12});
            expect(chrome.action.setIcon).not.toHaveBeenCalled();
        });

        it('skips the icon API when the tab state is unchanged', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'setSurfingkeysIcon', status: 'enabled'}, senderFor(12));
            expect(chrome.action.setIcon).toHaveBeenCalledTimes(1);
            // repeated reports of the same state (e.g. every page load) are no-ops
            dispatch({action: 'setSurfingkeysIcon', status: 'enabled'}, senderFor(12));
            expect(chrome.action.setIcon).toHaveBeenCalledTimes(1);
            // a real state change still updates the icon
            dispatch({action: 'setSurfingkeysIcon', status: 'disabled'}, senderFor(12));
            expect(chrome.action.setIcon).toHaveBeenCalledTimes(2);
            expect(chrome.action.setIcon).toHaveBeenLastCalledWith({path: 'icons/48-x.png', tabId: 12});
        });

        it('tracks icons per tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'setSurfingkeysIcon', status: 'enabled'}, senderFor(12));
            dispatch({action: 'setSurfingkeysIcon', status: 'lurking'}, senderFor(11));
            dispatch({action: 'setSurfingkeysIcon', status: 'enabled'}, senderFor(12));
            expect(chrome.action.setIcon).toHaveBeenCalledTimes(2);
        });
    });


    describe('more tab events', () => {
        it('announces activation once a tab finishes loading', () => {
            const {chrome} = bootstrap();
            chrome.tabs.onUpdated.fire(12, {status: 'complete'}, {...TABS[1], active: true});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(12, {subject: 'tabActivated'}, {frameId: 0});
        });

        it('stays quiet when a background tab finishes loading', () => {
            const {chrome} = bootstrap();
            chrome.tabs.onUpdated.fire(11, {status: 'complete'}, {...TABS[0], active: false});
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
        });

        it('activates the focused window\'s active tab', () => {
            const {chrome} = bootstrap();
            chrome.windows.onFocusChanged.fire(1);
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(12, {subject: 'tabActivated'}, {frameId: 0});
        });

        it('does nothing when the focused window has no tabs', () => {
            const {chrome} = bootstrap({chrome: {tabs: []}});
            chrome.windows.onFocusChanged.fire(1);
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
        });

        it.each(['onCreated', 'onDetached', 'onAttached'])(
            'refreshes tab indices on %s', (event) => {
                const {chrome, dispatch} = bootstrap();
                dispatch({action: 'updateSettings', scope: 'snippets', settings: {showTabIndices: true}}, {});
                chrome.tabs[event].fire({id: 14, index: 3, windowId: 1});
                expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                    11, {subject: 'tabIndexChange', index: 1}, {frameId: 0});
            });

        it('reports nothing for a sender that is not a tab', () => {
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch({action: 'tabURLAccessed', needResponse: true, url: 'u'}, {});
            expect(sendResponse).toHaveBeenCalledWith({});
        });

        it('survives a sync storage error while saving settings', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.runtime.lastError = {message: 'QUOTA_BYTES_PER_ITEM quota exceeded'};
            expect(() => dispatch({action: 'updateSettings', settings: {a: 1}}, senderFor(12))).not.toThrow();
            chrome.runtime.lastError = undefined;
        });
    });

    describe('tab history navigation', () => {
        const withHistory = () => {
            const boot = bootstrap();
            [11, 12, 13].forEach((tabId) => boot.chrome.tabs.onActivated.fire({tabId, windowId: 1}));
            boot.chrome.tabs.update.mockClear();
            return boot;
        };

        it('jumps to an absolute position in the tab history', () => {
            const {chrome, dispatch} = withHistory();
            dispatch({action: 'historyTab', index: 0}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('counts a negative index back from the end', () => {
            const {chrome, dispatch} = withHistory();
            dispatch({action: 'historyTab', index: -1}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenCalledWith(13, {active: true});
        });

        it('steps backward and clamps at the oldest entry', () => {
            const {chrome, dispatch} = withHistory();
            dispatch({action: 'historyTab', backward: true}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenLastCalledWith(12, {active: true});
            dispatch({action: 'historyTab', backward: true}, senderFor(12));
            dispatch({action: 'historyTab', backward: true}, senderFor(11));
            dispatch({action: 'historyTab', backward: true}, senderFor(11));
            expect(chrome.tabs.update).toHaveBeenLastCalledWith(11, {active: true});
        });

        it('steps forward and clamps at the newest entry', () => {
            const {chrome, dispatch} = withHistory();
            dispatch({action: 'historyTab', backward: false}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenLastCalledWith(13, {active: true});
        });

        it('does nothing without any history', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'historyTab', backward: true}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalled();
        });
    });

    describe('senders without a tab', () => {
        it('falls back to the active tab when stepping tabs', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'nextTab', repeats: 1}, {});
            // active tab is 12 at index 1, so next is 13
            expect(chrome.tabs.update).toHaveBeenCalledWith(13, {active: true});
        });

        it('falls back to the active tab when closing a run of tabs', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'closeTab', repeats: 1}, {});
            expect(chrome.tabs.remove).toHaveBeenCalledWith([12], expect.any(Function));
        });

        it('activates a tab in the same window directly', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'focusTab', tabId: 11, windowId: 1}, senderFor(12));
            expect(chrome.windows.update).not.toHaveBeenCalled();
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });
    });

    describe('marks on the current tab', () => {
        it('restores the scroll position in place when already on the marked url', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {marks: {a: {url: 'https://b.example/', scrollTop: 55}}}},
            });
            dispatch({action: 'jumpVIMark', mark: 'a'}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalled();
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                12, expect.objectContaining({subject: 'setScrollPos', scrollTop: 55}), {frameId: 0});
        });
    });

    describe('tab ordering edge cases', () => {
        it('keeps never-accessed tabs together at the end', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.state.tabs = [
                {id: 11, index: 0, windowId: 1, url: 'https://a/', title: 'A'},
                {id: 12, index: 1, windowId: 1, url: 'https://b/', title: 'B', lastAccessed: 300},
                {id: 13, index: 2, windowId: 1, url: 'https://c/', title: 'C'},
                {id: 14, index: 3, windowId: 1, url: 'https://d/', title: 'D', lastAccessed: 500},
            ];
            const {sendResponse} = dispatch({action: 'getTabs', needResponse: true, tabsThreshold: 1}, senderFor(12));
            const ids = sendResponse.mock.calls[0][0].tabs.map((t) => t.id);
            expect(ids[0]).toBe(14);
            expect(ids.slice(1).sort()).toEqual([11, 13]);
        });
    });

    describe('openLink extras', () => {
        it('drops a container id that matches the sender\'s own container on Firefox', () => {
            const {chrome, dispatch} = bootstrap({browser: {name: 'Firefox'}});
            const sender = {...senderFor(12), tab: {...TABS[1], cookieStoreId: 'c1'}};
            dispatch({action: 'openLink', url: 'https://dest/', tab: {tabbed: true, cookieStoreId: 'c1'}}, sender);
            expect(chrome.tabs.create.mock.calls[0][0].cookieStoreId).toBeUndefined();
        });

        it('queues a scroll position when navigating the current tab', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'openLink', url: 'https://dest/', tab: {}, scrollTop: 42}, senderFor(12));
            dispatch({action: 'tabURLAccessed', url: 'https://dest/', title: 'D'},
                {tab: {id: 999, index: 0, active: true}, frameId: 0, url: 'https://dest/'});
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
                999, expect.objectContaining({subject: 'setScrollPos', scrollTop: 42}), {frameId: 0});
        });
    });

    describe('sessions with new tab pages open', () => {
        it('closes leftover new tab pages after restoring a session', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {sessions: {work: {tabs: [['https://1/']]}}}},
            });
            chrome.state.tabs = [
                {id: 41, index: 0, windowId: 1, url: 'chrome://newtab/'},
                {id: 42, index: 1, windowId: 1, url: 'https://keep/'},
            ];
            dispatch({action: 'openSession', name: 'work'}, senderFor(12));
            expect(chrome.tabs.remove).toHaveBeenCalledWith([41]);
        });
    });

    describe('user script registration', () => {
        const snippetCode = (snippets) =>
            `import('./api.js').then((module) => {module.default("chrome-extension://surfingkeys/", ` +
            `(api, settings) => {${snippets}\n})});`;

        it('skips registration entirely when the API is unavailable', async () => {
            mockFetchText('snippets');
            const chromeMock = createChromeMock({tabs: []});
            delete chromeMock.userScripts;
            global.chrome = chromeMock;
            start(createBrowserStub());
            const sendResponse = jest.fn();
            chromeMock.runtime.onMessage.listeners[0](
                {action: 'loadSettingsFromUrl', needResponse: true, url: 'file:///home/me/sk.js'},
                senderFor(12), sendResponse);
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({status: 'Succeeded'}));
        });

        it('treats a throwing userScripts getter as unavailable', () => {
            const chromeMock = createChromeMock({tabs: []});
            Object.defineProperty(chromeMock, 'userScripts', {
                get() { throw new Error('not allowed'); },
                configurable: true,
            });
            global.chrome = chromeMock;
            start(createBrowserStub());
            const sendResponse = jest.fn();
            chromeMock.runtime.onMessage.listeners[0](
                {action: 'getSettings', needResponse: true}, senderFor(12), sendResponse);
            expect(sendResponse).toHaveBeenCalledWith({settings: expect.objectContaining({
                isUserScriptsAvailable: false,
            })});
        });

        it('leaves an already up-to-date user script alone', () => {
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.getScripts = jest.fn((filter, cb) =>
                cb([{id: 'settingsSnippets', js: [{code: snippetCode('unchanged')}]}]));
            dispatch({
                action: 'updateSettings',
                needResponse: true,
                settings: {showAdvanced: true, snippets: 'unchanged'},
            }, senderFor(12));
            expect(chrome.userScripts.unregister).not.toHaveBeenCalled();
            expect(chrome.userScripts.register).not.toHaveBeenCalled();
        });

        it('logs a getScripts failure and still calls back', () => {
            const error = jest.spyOn(console, 'error').mockImplementation(() => {});
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.getScripts = jest.fn((filter, cb) => {
                chrome.runtime.lastError = {message: 'nope'};
                cb([]);
                chrome.runtime.lastError = undefined;
            });
            const {sendResponse} = dispatch({
                action: 'updateSettings',
                needResponse: true,
                settings: {showAdvanced: true, snippets: 'x'},
            }, senderFor(12));
            expect(error).toHaveBeenCalledWith(expect.stringContaining('getScripts'), expect.anything());
            expect(sendResponse).toHaveBeenCalledWith({error: ''});
            error.mockRestore();
        });

        it('logs a getScripts failure on the unregister path', () => {
            const error = jest.spyOn(console, 'error').mockImplementation(() => {});
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.getScripts = jest.fn((filter, cb) => {
                chrome.runtime.lastError = {message: 'nope'};
                cb([]);
                chrome.runtime.lastError = undefined;
            });
            dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
            expect(error).toHaveBeenCalledWith(expect.stringContaining('getScripts'), expect.anything());
            error.mockRestore();
        });

        it('logs a registration failure', () => {
            const error = jest.spyOn(console, 'error').mockImplementation(() => {});
            const {chrome, dispatch} = bootstrap();
            chrome.userScripts.register = jest.fn((scripts, cb) => {
                chrome.runtime.lastError = {message: 'bad script'};
                cb();
                chrome.runtime.lastError = undefined;
            });
            dispatch({
                action: 'updateSettings',
                needResponse: true,
                settings: {showAdvanced: true, snippets: 'x'},
            }, senderFor(12));
            expect(error).toHaveBeenCalledWith(expect.stringContaining('userScripts API error'), expect.anything());
            error.mockRestore();
        });

        it('registers snippets when a full settings read has advanced mode on', () => {
            const {chrome, dispatch} = bootstrap({
                browser: {settings: {showAdvanced: true, snippets: 'api.map("a","b");'}},
            });
            dispatch({action: 'getSettings', needResponse: true}, senderFor(12));
            expect(chrome.userScripts.register).toHaveBeenCalledWith(
                [expect.objectContaining({js: [{code: snippetCode('api.map("a","b");')}]})],
                expect.any(Function));
        });
    });

    describe('channel scope', () => {
        // The scope naming a document's DOM-event channels. A user script shares the
        // document with the content script but not its JS world, so the background is
        // the only way across -- and the only one, since page script cannot send an
        // extension message and must never learn the scope.
        const inDocument = (tabId, documentId, frameId = 0) => ({
            ...senderFor(tabId), documentId, frameId,
        });

        // The content script in the frame being asked, answering (or not) the way
        // chrome.tabs.sendMessage reports it.
        const frameAnswers = (chrome, answer) => {
            chrome.tabs.sendMessage.mockImplementation((tabId, message, options, cb) => {
                const res = answer({tabId, message, options});
                chrome.runtime.lastError = res && res.lastError;
                cb(res && res.reply);
                delete chrome.runtime.lastError;
            });
        };

        const ask = (chrome, sender) => {
            const sendResponse = jest.fn();
            const kept = chrome.runtime.onUserScriptMessage.fire(
                runtimeMessage('getChannelScope', {}, true), sender, sendResponse);
            return {sendResponse, kept};
        };

        it('hands a user script the scope its own frame is using', () => {
            const {chrome} = bootstrap();
            frameAnswers(chrome, () => ({reply: {scope: 'abc123'}}));

            const {sendResponse, kept} = ask(chrome, inDocument(12, 'd1'));
            // The answer arrives from another frame, so the message channel has to
            // stay open for it.
            expect(kept).toEqual([true]);
            expect(sendResponse).toHaveBeenCalledWith({scope: 'abc123'});
        });

        it('asks the sender document rather than its frame', () => {
            const {chrome} = bootstrap();
            const seen = [];
            frameAnswers(chrome, ({tabId, message, options}) => {
                seen.push({tabId, subject: message.subject, options});
                return {reply: {scope: 'abc123'}};
            });

            ask(chrome, inDocument(12, 'd1', 3));
            // A frame reuses its frameId across navigations, so mid-navigation the
            // frameId can name the document that replaced the sender's.
            expect(seen).toEqual([
                {tabId: 12, subject: 'getChannelScope', options: {documentId: 'd1'}},
            ]);
        });

        it('falls back to the frame when there is no document id', () => {
            const {chrome} = bootstrap();
            const seen = [];
            frameAnswers(chrome, ({options}) => {
                seen.push(options);
                return {reply: {scope: 'abc123'}};
            });

            ask(chrome, {...senderFor(12), frameId: 3});
            expect(seen).toEqual([{frameId: 3}]);
        });

        it('reports that nothing answered instead of inventing a scope', () => {
            const {chrome} = bootstrap();
            // Any scope but that document's own names channels nobody listens on, and
            // a guessable one would open them to the page. The content script
            // registers this handler at document_start, so a miss here is worth
            // another ask and the caller retries.
            frameAnswers(chrome, () => ({lastError: {message: 'no receiving end'}}));

            const {sendResponse} = ask(chrome, inDocument(12, 'd1'));
            expect(sendResponse).toHaveBeenCalledWith({error: 'no receiving end'});
        });

        it('reports an answer that carries no scope', () => {
            const {chrome} = bootstrap();
            frameAnswers(chrome, () => ({reply: {}}));

            const {sendResponse} = ask(chrome, inDocument(12, 'd1'));
            expect(sendResponse).toHaveBeenCalledWith({error: 'the frame did not answer'});
        });

        it('refuses a sender with no frame to ask, and says not to ask again', () => {
            const {chrome} = bootstrap();
            frameAnswers(chrome, () => ({reply: {scope: 'abc123'}}));

            const {sendResponse} = ask(chrome, {});
            // Marked terminal: no number of retries names a frame the sender never
            // had, so the caller should spend its budget elsewhere.
            expect(sendResponse).toHaveBeenCalledWith({error: 'no frame to ask', terminal: true});
            expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
        });
    });

    describe('ui host relay', () => {
        // The road between a child frame's content script and the relay in the top
        // frame (uiframe.js). It exists so that no window message has to be trusted:
        // page script can post any of those, but cannot send an extension message.
        const inFrame = (tabId, frameId, documentId) => ({...senderFor(tabId), frameId, documentId});
        const relayed = (chrome) => chrome.tabs.sendMessage.mock.calls
            .filter((c) => c[1] && /^relayTo/.test(c[1].subject))
            .map((c) => ({tabId: c[0], message: c[1], options: c[2]}));

        it('hands a child frame\'s message to its own tab\'s top frame, naming the sender', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch(runtimeMessage('relayToUiHost', {message: {action: 'openOmnibar'}}), inFrame(12, 3, 'd3'));
            expect(relayed(chrome)).toEqual([{
                tabId: 12,
                message: {subject: 'relayToUiHost', message: {action: 'openOmnibar'}, frameId: 3, documentId: 'd3'},
                options: {frameId: 0},
            }]);
        });

        it('takes the sender\'s frame from the browser, never from the message', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch(runtimeMessage('relayToUiHost', {message: {action: 'x'}, frameId: 7, documentId: 'forged'}), inFrame(12, 3, 'd3'));
            expect(relayed(chrome)[0].message).toMatchObject({frameId: 3, documentId: 'd3'});
        });

        it('relays nothing for the top frame, which calls the relay directly', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch(runtimeMessage('relayToUiHost', {message: {action: 'x'}}), senderFor(12));
            dispatch(runtimeMessage('relayToUiHost', {message: {action: 'x'}}), {});
            expect(relayed(chrome)).toEqual([]);
        });

        it('answers a child frame by its document, or by its frame when there is none', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch(runtimeMessage('relayToFrame', {frameId: 3, documentId: 'd3', message: {action: 'activated'}}), senderFor(12));
            dispatch(runtimeMessage('relayToFrame', {frameId: 4, message: {action: 'activated'}}), senderFor(12));
            expect(relayed(chrome)).toEqual([
                {tabId: 12, message: {subject: 'relayToFrame', message: {action: 'activated'}}, options: {documentId: 'd3'}},
                {tabId: 12, message: {subject: 'relayToFrame', message: {action: 'activated'}}, options: {frameId: 4}},
            ]);
        });

        it('answers only on behalf of the top frame, which holds the relay', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch(runtimeMessage('relayToFrame', {frameId: 4, message: {action: 'executeUserCommand'}}), inFrame(12, 3));
            expect(relayed(chrome)).toEqual([]);
        });
    });

    describe('image requests', () => {
        it('re-encodes the fetched image as a data url', async () => {
            mockFetchText('binary');
            global.createImageBitmap = jest.fn(() => Promise.resolve({width: 2, height: 2}));
            global.OffscreenCanvas = jest.fn(function OffscreenCanvasStub(width, height) {
                this.width = width;
                this.height = height;
                this.getContext = () => ({drawImage: jest.fn()});
                this.convertToBlob = () => Promise.resolve(new Blob(['png'], {type: 'image/png'}));
            });
            const {dispatch} = bootstrap();
            const {sendResponse} = dispatch(
                {action: 'requestImage', needResponse: true, url: 'https://img.example/x.png'}, senderFor(12));
            await flushPromises();
            expect(global.OffscreenCanvas).toHaveBeenCalledWith(2, 2);
            // FileReader delivers onload on a later task than the promise chain
            await flushPromises();
            expect(sendResponse).toHaveBeenCalledWith({text: expect.stringContaining('data:')});
        });
    });

    describe('frame discovery', () => {
        it('injects a probe that degrades to frame 0', () => {
            const {chrome, dispatch} = bootstrap();
            dispatch({action: 'nextFrame', frameId: 'f1'}, senderFor(12));
            const injection = chrome.scripting.executeScript.mock.calls[0][0];
            expect(injection.target).toEqual({allFrames: true, tabId: 12});
            // getFrameId only exists inside a Surfingkeys content script
            expect(injection.func()).toBe(0);
        });
    });

    describe('tab history housekeeping', () => {
        it('forgets a closed tab from the history', () => {
            const {chrome, dispatch} = bootstrap();
            [11, 12, 13].forEach((tabId) => chrome.tabs.onActivated.fire({tabId, windowId: 1}));
            chrome.tabs.onRemoved.fire(12);
            chrome.tabs.update.mockClear();

            // with 12 gone the history is [11, 13], so "last tab" is 11
            dispatch({action: 'goToLastTab'}, senderFor(13));
            expect(chrome.tabs.update).toHaveBeenCalledWith(11, {active: true});
        });

        it('keeps at most ten entries', () => {
            const {chrome, dispatch} = bootstrap();
            for (let tabId = 100; tabId < 113; tabId++) {
                chrome.tabs.onActivated.fire({tabId, windowId: 1});
            }
            chrome.tabs.update.mockClear();
            // the oldest entries were shifted out, so index 0 is no longer tab 100
            dispatch({action: 'historyTab', index: 0}, senderFor(12));
            expect(chrome.tabs.update).not.toHaveBeenCalledWith(100, {active: true});
            expect(chrome.tabs.update).toHaveBeenCalledTimes(1);
        });
    });

});
