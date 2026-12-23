/**
 * English dictionary, and the source of truth for the key set.
 *
 * Plain nested objects, so `t('toast.drillDeleted')` is a dotted path lookup.
 * A value is either a string, or `{one, other}` for anything that counts.
 *
 * `js/locales/es.js` must carry exactly these keys - the integration suite
 * fails the build otherwise, which is the point: a half-translated language
 * would otherwise ship silently and leave English words in the middle of a
 * Spanish screen.
 *
 * These are the English strings as they already appear in the app. Keys are
 * grouped by the screen that uses them, and the comment above each group says
 * which module owns them.
 *
 * Sentence case, and an ellipsis character (…) rather than three dots: a toast
 * is read at arm's length next to a table, and "Drill Deleted" reads like a
 * heading, not like something the app just told you.
 */

import { APP_VERSION } from '../changelog.js';

export const en = {
    app: {
        title: 'Nova Drill | Tenisdemesa.ar',
        // The narrow form of the name, for a header too small for the full one.
        // A brand mark, so identical in both languages - see AGENTS.md.
        shortTitle: 'Nova'
    },

    // --- index.html: the hamburger menu and the header ---
    menu: {
        drill: 'Drill',
        downloadDrill: 'Download Drill',
        exportDrills: 'Export Drills',
        importDrills: 'Import Drills',
        settings: 'Settings',
        about: 'About',
        statistics: 'Statistics',
        ai: 'AI assistant'
    },

    // --- index.html: the tabs above the drill list ---
    tab: {
        basic: 'Basic',
        combined: 'Combined',
        complex: 'Complex',
        'custom-a': 'Custom A',
        'custom-b': 'Custom B',
        'custom-c': 'Custom C',
        // "AI" here, "IA" in Spanish: the abbreviation is not a brand mark, it
        // is the local spelling of the same two words.
        ia: 'AI'
    },

    // --- ui.js: the connection card, and index.html controls on it ---
    status: {
        disconnected: 'Disconnected',
        connected: 'Connected',
        connecting: 'Connecting…',
        picking: 'Pick your robot…',
        authorising: 'Authorising…',
        failed: 'Connection failed'
    },

    // --- index.html + ui.js: the control card and the footer ---
    label: {
        count: 'Count',
        timeSeconds: 'Time (s)',
        pauseSeconds: 'Pause (s)',
        drillSelection: 'Drill Selection',
        shareCode: 'Share Code',
        selectDestination: 'Select Destination',
        drillNameMax40: 'Drill name (max 40 characters)',
        // The collapsed session-setup row. The "short" forms are one line of
        // prose ("Pos 8 · ★★ · Reps 10 · Pause 0.0s"), not field labels.
        runSetup: 'Session setup',
        ballLevel: 'Difficulty',
        robotPosition: 'Robot position',
        mode: 'Mode',
        positionShort: 'Pos {n}',
        repsShort: 'Reps {n}',
        timeShort: 'Time {n}s',
        pauseShort: 'Pause {n}s',
        // Series with rest. The long form multiplies: "3×10 reps"/"3×60s", and
        // the rest is "Rest 45s". They replace the pause in the collapsed line
        // when sets are on, because all three do not fit at 375px.
        sets: 'Sets',
        restSeconds: 'Rest (s)',
        repsSets: '{sets}×{n} reps',
        timeSets: '{sets}×{n}s',
        restShort: 'Rest {n}s',
        setsHint: 'Each set plays the count above; the rest comes between sets.',
        starsHint: 'More stars: more speed and spin.',
        // Playback modifiers: the left-handed mirror and the table trim. Both
        // are applied on the way to the robot and never rewrite a drill; the
        // "short" forms are the marks in the collapsed summary.
        mirror: 'Left-handed (mirror)',
        mirrorHint: 'Mirrors backhand and forehand. Drill names do not change.',
        mirrorShort: 'Lefty',
        calibration: 'Calibration',
        calibrationHint: 'Shifts every ball on this table. It stays on this phone.',
        calibrationShort: 'Cal',
        // The chip in a drill row's meta line. The mark used to be a 6px dot
        // painted on top of the pencil, which said nothing in words.
        lastPlayed: 'Last'
    },

    // --- index.html + main.js: the nine-square robot position grid, drawn the
    //     way the manufacturer's app draws it: back edge at the top, the net at
    //     the bottom, and the names from the PLAYER's view across the net. ---
    position: {
        net: 'Net',
        you: 'You',
        hint: 'Where the robot stands, seen from your end. 8 is the standard position.',
        9: 'Back, left',
        8: 'Back, center',
        7: 'Back, right',
        6: 'Middle, left',
        5: 'Middle, center',
        4: 'Middle, right',
        3: 'Near net, left',
        2: 'Near net, center',
        1: 'Near net, right'
    },

    // --- index.html + main.js: the table trim. Two numbers that correct what
    //     this app's model assumes against what this table actually does; one
    //     notch of depth is 3 height units away from the table line. ---
    calibration: {
        depthAxis: 'Shorter · Longer',
        lateralAxis: 'Left · Right',
        shorter: 'Shorter',
        longer: 'Longer',
        left: 'Left',
        right: 'Right',
        reset: 'Reset'
    },

    mode: {
        reps: 'Reps',
        time: 'Time'
    },

    // --- index.html: button captions. Shared by the modals, the editor and
    //     Settings, so they live here rather than being repeated per screen. ---
    action: {
        connect: 'Connect',
        disconnect: 'Disconnect',
        retry: 'Retry',
        save: 'Save',
        saveAs: 'Save As',
        saveDrill: 'Save Drill',
        downloadImport: 'Download & Import',
        test: 'Test',
        delete: 'Delete',
        remove: 'Remove',
        close: 'Close',
        open: 'Open',
        import: 'Import',
        export: 'Export',
        reset: 'Reset',
        restore: 'Restore',
        erase: 'Erase',
        install: 'Install',
        newPreset: '+ New Preset',
        savePreset: 'Save Preset',
        on: 'On',
        off: 'Off',
        undo: 'Undo'
    },

    // --- index.html: modal titles ---
    modal: {
        importDrill: 'Import Drill',
        saveAsNew: 'Save As New Drill',
        ballPresets: 'Ball Presets',
        newPreset: 'New Preset',
        editPreset: 'Edit Preset',
        about: 'About',
        sessionSummary: 'Session Summary'
    },

    // --- runner.js + index.html: the run overlay ---
    run: {
        getReady: 'GET READY',
        go: 'GO!',
        remaining: 'REMAINING',
        pause: 'PAUSE',
        resume: 'RESUME',
        stop: 'STOP',
        // The run screen, read from two metres away. See AGENTS.md.
        startNow: 'START NOW',
        paused: 'PAUSED',
        done: 'DONE',
        repeat: 'REPEAT',
        close: 'CLOSE',
        time: 'TIME',
        // A "rep" is one pass through the whole sequence, not one ball: the
        // number on the ring counts these, so the unit has to say so. "round"
        // and not "set" - a set is the block separated by a rest (`setsLabel`),
        // and the two numbers are on screen together during a run with sets.
        unitSeries: { one: 'round', other: 'rounds' },
        unitBalls: { one: 'ball', other: 'balls' },
        unitTime: 'remaining',
        // Reading a rest was spelled out twice on purpose: the state line says
        // REST and the sentence under it says which set comes next.
        rest: 'REST',
        skipRest: 'SKIP REST',
        nextSet: 'Set {n} of {total} next',
        setsLabel: 'Set {n}/{total}',
        setsDone: { one: '{n} set', other: '{n} sets' },
        linkLost: 'Lost the connection to the robot'
    },

    // --- js/cue.js: what the beeps mean, said in words for a screen reader ---
    cue: {
        getReady: 'Get ready',
        started: 'Drill started',
        paused: 'Drill paused',
        resumed: 'Drill resumed',
        rested: 'Rest between sets',
        nextSet: 'Next set',
        done: 'Drill finished',
        linkLost: 'Lost the connection to the robot'
    },

    // --- index.html: the session summary pills ---
    summary: {
        complete: 'Training session complete!',
        topDrills: 'Most played this session',
        trainingTime: 'Training time: {time}'
    },

    // --- index.html: the About modal ---
    about: {
        viewOnGithub: 'View on GitHub',
        siteBlurb: 'Find table tennis tournaments all over Argentina.',
        thanks: 'An independent continuation of the original Nova app. Thanks to its author for the work this is built on.',
        originalProject: 'Visit the original project',
        whatsNew: "What's new"
    },

    // The text itself is in js/changelog.js.
    changelog: {
        title: "What's new",
        version: 'Version {version}'
    },

    // --- ui.js: the footer counter. JS owns this line after boot; the markup
    //     copy only exists so the page reads right before then. ---
    footer: {
        totals: 'Balls: {balls} | Drills: {drills}',
        version: `Version ${APP_VERSION}`
    },

    // --- bluetooth.js: the sentences behind a failed connection. This is the
    //     most-read error text in the app, because connecting is the first
    //     thing anyone does at the table. ---
    ble: {
        pickerFailed: 'Could not open the device picker',
        // Every iOS browser, and any desktop browser without Web Bluetooth.
        // "Pick your robot…" for a picker that cannot open is a dead spinner.
        // The missing-Web-Bluetooth sentence names Bluefy: an iPhone can run
        // the app there, so it is not a generic "not supported".
        unsupported: 'This browser cannot talk to the robot. Open the app in Chrome on Android, or in Bluefy on iPhone.',
        noAnswer: 'The robot did not answer. Move it closer, make sure it is on, then try again.',
        noAuthorise: 'Connected to the robot but it did not finish authorising. Try again.',
        alreadyConnected: 'That robot is still connected to another tab. Disconnect it and try again.',
        notNova: 'That device does not look like a Nova robot.',
        noService: 'The robot answered but did not offer the Nova service. Check you picked the right device.',
        generic: 'Could not connect: {reason}'
    },

    // --- editor.js: the ball editor ---
    editor: {
        drillName: 'Drill Name',
        shareDrill: 'Share Drill',
        // Not "Random": the step order is what it shuffles. A step's variants
        // are picked at random either way, and one word for both meant neither.
        random: 'Random order',
        testDrill: 'Test drill',
        ball: 'Ball {n}',
        ballOfMax: 'Ball {n} of {max}',
        variant: 'Variant {n}',
        variantHint: 'One variant is picked at random on each repetition',
        addFromPreset: 'Add from preset',
        duplicateBall: 'Duplicate Ball',
        duplicateLastBall: 'Duplicate the last ball',
        addVariant: '+ Variant',
        saveBallAsPreset: 'Save this ball as a preset',
        rotation: 'Rotation:',
        // A factory drill opens one of the three stored levels; a custom or AI
        // drill is one saved drill and the stars are a playback modifier.
        levelStored: 'Level {n} (stored)',
        starsModifier: '{stars} · more speed and spin',
        robot: 'Robot: {position}',
        connectToTest: 'Connect the robot to test',
        packetLimit: 'The robot takes {n} balls at a time, so longer drills have a very short break.',
        more: 'More options'
    },

    // --- editor.js + presetUi.js: the shared ball fields. Both forms show the
    //     same six, so they share one set of labels. ---
    field: {
        speed: 'Speed',
        spin: 'Spin',
        height: 'Height',
        drop: 'Drop',
        bpm: 'BPM',
        // "BPM" is the only abbreviation left in the form and nothing explained
        // it. It is the field's hint, the card's `title` and part of the field's
        // accessible name. This is the one hint allowed to wrap
        // (`.range-hint.wrap`): at 320px the phrase is wider than the card.
        bpmHint: 'balls per minute',
        reps: 'Reps',
        scatter: 'Scatter',
        dropHint: 'L/R',
        // A serve is a negative height: the ball bounces on the robot's half,
        // clears the net and bounces again. Nothing on screen said so.
        heightHint: 'Negative = serve (two bounces)'
    },

    unit: {
        // Compact on purpose: "Spin" + "Max 6" already cramped a 66px field
        // header at 320px, and "Max 10" spilled into the next card. Same
        // string in both languages so neither can regress alone.
        max: '\u2264{n}',
        top: 'TOP',
        back: 'BACK',
        drills: 'Drills',
        balls: 'Balls',
        time: 'Time',
        connected: 'Connected',
        training: 'Training',
        minutes: '{n} min',
        sessions: 'Sessions',
        countDrills: {
            one: '{n} drill',
            other: '{n} drills'
        },
        countBalls: {
            one: '{n} ball',
            other: '{n} balls'
        },
        // A preset's cross-product. "9 balls" read as "nine runs of this ball",
        // which is the opposite of what a variant step does.
        countCombinations: {
            one: '{n} combination',
            other: '{n} combinations'
        },
    },

    // --- presetUi.js + presets.js: the preset sheet and editor. ---
    preset: {
        placement: 'Placement',
        depth: 'Depth',
        placementAxis: 'Placement (Drop L/R)',
        placementHint: 'Which way the ball goes, seen by the receiver (right-handed): backhand is negative, forehand positive.',
        addPlacement: '+ Add placement',
        useStandardPlacements: 'Use BH / Center / FH',
        depthAxis: 'Depth (Height)',
        depthHint: 'How far the ball carries. Use this to go short / mid / long off the same serve.',
        addDepth: '+ Add depth',
        useStandardDepths: 'Use Short / Mid / Long',
        useServeDepths: 'Use serve short / mid / long',
        overrideDrop: 'The base drop only reaches “+ Ball · 1”: the placement axis below decides the rest.',
        overrideHeight: 'The base height only reaches “+ Ball · 1”: the depth axis below decides the rest.',
        // Each insert button states the shape it produces. Three buttons with
        // one "9 balls" line above them read as three ways to add nine balls.
        addBallOne: '+ Ball · 1',
        addVariants: 'Variants · 1 step, {n} random',
        addSequence: {
            one: 'Sequence · {n} step',
            other: 'Sequence · {n} steps'
        },
        empty: 'No presets yet.<br>Create one here, or save any ball from the drill editor as a preset.',
        titleOpenDrill: 'Open a drill to add presets',
        titleDrillFull: 'Drill is full ({max} balls)',
        bannerOpenDrill: 'Open a drill to add presets.',
        bannerFull: 'This drill is full ({max} balls). Remove one to make room.',
        bannerRoom: 'Only {n} steps left in this drill: the longer sequences do not fit.',
        editTitle: 'Edit preset',
        spot: 'Spot {n}',
        depthLabel: 'Depth {n}',
        addsOneBall: 'Adds 1 ball',
        addsBalls: 'Adds {n} balls: {placements} × {depths}',
        // The two axis counts, with their own plural forms: the summary read
        // "3 placements x 1 depths" whenever one axis had a single entry.
        placementCount: {
            one: '{n} placement',
            other: '{n} placements'
        },
        depthCount: {
            one: '{n} depth',
            other: '{n} depths'
        },
        describe: 'Speed {speed} · Spin {spin} · {type} · {bpm} bpm',
        newName: 'New preset',
        // Display names for an untouched built-in, exactly like the factory
        // drill labels: the STORED name is English (see presetDisplayName) and
        // only the label on a card moves. Listed by id, so a rename or a
        // retune the user made keeps their own name.
        builtin: {
            preset_short_under: 'Short under serve',
            preset_long_under: 'Long under serve',
            preset_short_side: 'Short sidespin serve',
            preset_long_side: 'Long sidespin serve',
            preset_heavy_push: 'Heavy backspin push',
            preset_safe_push: 'Safe push',
            preset_fast_drive: 'Fast drive',
            preset_loop: 'Topspin loop'
        }
    },

    // --- i18n.js: the built-in preset axis labels. Translated at render time
    //     because they are stored inside the preset, not just drawn. ---
    axis: {
        bh: 'BH',
        center: 'Center',
        fh: 'FH',
        short: 'Short',
        mid: 'Mid',
        long: 'Long'
    },

    // --- i18n.js: factory drill names, composed from these tokens. The keys
    //     themselves stay in English in storage and in the shared CSV. ---
    drill: {
        sep: ' ',
        stroke: {
            push: 'Push',
            drive: 'Drive',
            loop: 'Loop'
        },
        side: {
            b: '(B)',
            f: '(F)'
        },
        word: {
            random: 'Random',
            all: 'All'
        },
        newDrill: 'New Drill',
        sharedDrill: 'Shared Drill',
        noBalls: 'No balls yet'
    },

    // --- settingsUi.js: the Settings screen ---
    lang: {
        en: 'English',
        es: 'Español'
    },

    settings: {
        appearance: 'Appearance',
        language: 'Language',
        languageDesc: 'Which language the app speaks.',
        // The Training group: the cues that play during a drill. The key is
        // `nova_training_prefs` and it stays on this device - it describes the
        // phone, not the training, so it is not in the cloud backup.
        training: 'Training',
        trainingSound: 'Sound cues',
        trainingSoundDesc: 'A tick through the countdown, a higher go, and two tones at the end.',
        trainingVibrate: 'Vibration',
        trainingVibrateDesc: 'The same cues as a short buzz, for a muted phone.',
        trainingCountdown: 'Countdown',
        trainingCountdownDesc: 'Seconds before the drill starts. 0 starts immediately.',
        trainingGoal: 'Session goal',
        trainingGoalDesc: 'Training time target for each session. Off disables it.',
        trainingGoalOff: 'Off',
        trainingRemote: 'Bluetooth remote',
        trainingRemoteDesc: 'Works with a media remote\'s play/pause button, or an Android selfie remote mapped to F9 with Key Mapper. One press pauses or resumes; two quick presses stop.',
        secondsShort: '{n} s',
        trainingOn: 'Cues on',
        trainingOff: 'Silent',
        presets: 'Presets',
        drills: 'Drills',
        drillTap: {
            title: 'Tapping a drill',
            edit: 'Edits',
            play: 'Starts',
            editDesc: 'Opens the editor. The play button starts the drill.',
            playDesc: 'Starts the drill. Tap the pencil, or press and hold, to edit.',
            editNote: 'Tap to edit',
            playNote: 'Tap to start'
        },
        exportDrills: 'Export drills (CSV)',
        exportDrillsDesc: 'The complete file, compatible with other apps.',
        importDrills: 'Import drills (CSV)',
        importDrillsDesc: 'Replaces your custom drills with the ones in the file.',
        statistics: 'Statistics',
        app: 'App',
        data: 'Data',
        dataNote: 'Erases everything',
        managePresets: 'Manage presets',
        presetsInLibrary: '{n} in your library',
        exportPresets: 'Export presets',
        exportPresetsJsonDesc: 'JSON keeps every detail; CSV opens in a spreadsheet.',
        exportPresetsCsvDesc: 'Spreadsheet-friendly format.',
        importPresets: 'Import presets',
        importPresetsDesc: 'JSON or CSV. Names that already exist are skipped.',
        resetPresets: 'Reset preset library',
        resetPresetsDesc: 'Back to the 8 shipped presets.',
        saveAsDefault: 'Save as default',
        saveAsDefaultDesc: 'Saves the current drills so a factory reset can bring them back.',
        restoreDefaults: 'Restore defaults',
        restoreDefaultsDesc: 'Back to the shipped drills, keeping your custom ones.',
        trainingHistory: 'Training history',
        trainingHistoryDesc: {
            one: '{n} session recorded.',
            other: '{n} sessions recorded.'
        },
        offlineUse: 'Offline use',
        offlineReady: 'Saved on this device. It opens and runs with no signal.',
        offlinePreparing: 'Preparing the offline copy…',
        installApp: 'Install app',
        installed: 'Installed',
        installedDesc: 'Open Nova from your home screen. It runs without a browser or a signal.',
        installableDesc: 'Puts Nova on your home screen so it opens like a normal app.',
        installDeclined: 'Not now. Your drills and settings are safe either way.',
        sessionCount: {
            one: '{n} session',
            other: '{n} sessions'
        },
        offlineReadyShort: 'Ready offline',
        offlinePreparingShort: 'Preparing…',
        // Chrome and Safari hide this in different menus, and Chrome's
        // instruction does not exist on an iPhone. It is HTML (data-i18n-html).
        installUnsupported: 'This browser is not offering it. In Chrome, use the ⋮ menu → Add to Home screen. On iPhone, Share → Add to Home Screen.',
        resetStats: 'Reset statistics',
        resetStatsDesc: '{balls} balls · {drills} drills · clears the history too.',
        factoryReset: 'Factory reset',
        factoryResetDesc: 'Erases everything, including presets.',
        foot: 'Nova Drill | Tenisdemesa.ar · Version ' + APP_VERSION
    },

    // --- account.js / sync.js: the tenisdemesa.ar account ---
    //
    // Everything here is optional. The app is localStorage-first and works
    // with no account, so this section is a backup and nothing else, and the
    // copy never implies the app needs it.
    account: {
        section: 'Account & backup',
        signedInShort: 'Signed in',
        signedOutShort: 'No account',
        signIn: 'Sign in',
        signInDesc: 'Optional: the app works without an account. Use your tenisdemesa.ar account to keep a backup of your drills. It takes you to tenisdemesa.ar and brings you back.',
        signOut: 'Sign out',
        signOutDesc: 'Your drills stay on this device. Only the backup is removed.',
        backupNow: 'Back up now',
        backupNowDesc: 'Sends your drills, presets and history to your account.',
        backupAction: 'Back up',
        restore: 'Restore backup',
        restoreDesc: 'Replaces what is on this device with the last backup.',
        backupNever: 'Not backed up yet',
        backupAt: 'Backed up {when}',
        backupAtShort: 'Backup {when}',
        backupFailed: 'The backup did not go through.',
        backupDone: 'Backed up.',
        restoreNone: 'There is no backup to restore yet.',
        restoreFailed: 'The restore did not go through.',
        restoreConfirm: 'Replace your drills, presets, history, language and theme with your last backup? Anything done since that backup is lost.',
        restoreDone: 'Your backup was restored.',
        needAccount: 'Sign in first.',
        // The one thing somebody might assume a backup sweeps up.
        keyStaysHere: 'Your AI API key stays on this device and is never backed up.'
    },

    // --- ui.js: the IA tab ---
    ia: {
        emptyList: 'Nothing here yet. Build a drill in the AI assistant and save it, and it shows up here.',
        openAssistant: 'Open the assistant',
        meta: 'Built by the assistant',
        // The row's three buttons say A / B / C, so the NOUN has to be on screen
        // somewhere: "Move to: A" is a destination, "Move to A" is nothing.
        moveLabel: 'Move to:',
        moveTo: 'Move to Custom {bank}',
        source: {
            voice: 'Spoken',
            text: 'Typed',
            model: 'From the model'
        }
    },

    // --- ui.js: an empty Custom A/B/C set ---
    custom: {
        // The empty set used to be a lone "+" in the middle of nothing. The + is
        // still the action; this is the sentence that says what it does.
        emptySet: 'Nothing here yet. Tap + to create one.'
    },

    // --- favourites.js + ui.js: the star in the editor and the ★ filter ---
    favourites: {
        title: 'Favorites',
        add: 'Add to favorites',
        remove: 'Remove from favorites',
        empty: 'No favorites yet. Open a drill and tap the star.'
    },

    // --- recent.js + ui.js: the clock filter and the Recently played list ---
    recent: {
        title: 'Recently played',
        empty: 'Drills you play will show up here.'
    },

    // --- aiConfig.js + settingsUi.js: the AI assistant settings section ---
    settingsAi: {
        section: 'AI assistant',
        // One plain sentence before the first field: what a key IS, who sells
        // one, and what still works without it. The form started at "PROVIDER /
        // BASE URL / API KEY" and never said what any of it was for.
        intro: 'A key comes from an AI service you have an account with: create one there, copy its key, and paste it below. You can also start with nothing set up - the assistant reads short commands on this device, with no signal.',
        // The three things inside it. Sixteen flat rows could not be
        // scanned; three named groups can.
        groupModel: 'Model',
        groupVoice: 'Voice',
        groupBehaviour: 'Behaviour',
        notConfigured: 'Not set up',
        configured: 'Configured',
        textModel: 'Text model',
        textModelDesc: 'Optional. With nothing set up, the assistant still reads short commands on this device, with no signal.',
        voiceModel: 'Voice model',
        voiceModelDesc: 'Transcribes what you say. Spoken replies stay on the browser\u2019s own voice, which is free and works offline.',
        followText: 'Use the text model for voice too',
        followTextDesc: 'Follows whatever the text model is set to, right now.',
        detach: 'Use a different voice model',
        following: 'Following: {model}',
        // Only when the text model it follows has no id yet: "Following: not set
        // up" is a sentence about two things at once.
        followingNone: 'Follows the text model, which is not set up yet.',
        provider: 'Provider',
        baseUrl: 'Base URL',
        apiKey: 'API key',
        model: 'Model',
        fetchModels: 'Fetch models',
        testConnection: 'Test connection',
        speakReplies: 'Speak replies',
        speakRepliesDesc: 'Reads the answer out loud using your browser\u2019s own voice.',
        remember: 'Remember this conversation',
        rememberDesc: 'Off: the history is per session and gone when you close the tab.',
        clearKey: 'Clear API key',
        clearKeyDesc: 'Forgets the key on this device. Everything else stays.',
        // Shown under the key field while it is EMPTY. It used to print the
        // "saved on this device" line next to a blank field, which contradicts
        // both the field and the "Not set up" row above.
        keyEmpty: 'Nothing saved yet. Paste a key here when you have one; without it the assistant reads short commands on this device.',
        keyStored: 'Saved on this device and sent only to the base URL above.',
        keySessionOnly: 'Session only: the key is kept in memory and gone when this tab closes.',
        keyWarning: 'The key is stored in this browser\u2019s local storage, which any script on the site can read. That is fine on your own phone and not fine on a shared machine \u2014 use the session-only option there.',
        sessionOnly: 'Keep the key in memory only',
        language: 'Reply language',
        languageInherit: 'Same as the app',
        testing: 'Testing\u2026',
        ok: 'Connected. The model replied.',
        // Reached, but the model thought for the whole budget and sent no
        // words. That is a working endpoint, and saying otherwise sends the
        // user hunting for a key problem they do not have.
        // No control raises a token budget in this app, so naming one sent
        // people looking for a setting that does not exist.
        okSpentBudget: 'Connected. The model ran out of room to answer (it spent the whole budget thinking). Try again, or pick a model that answers sooner.',
        failed: 'Could not reach that service',
        noModels: 'The service returned no models.',
        modelsLoaded: '{n} models loaded',
        cleared: 'API key cleared',
        savedMsg: 'AI settings saved'
    },

    provider: {
        openrouter: 'OpenRouter',
        openai: 'OpenAI',
        custom: 'Custom'
    },

    // --- settingsUi.js: the theme cards. Themes are named, not styled. ---
    // All four are dark now - they are four accent hues over one shared set of
    // surfaces - so the names are the accents, not the light/dark split.
    theme: {
        standard: 'Mesa',
        ocean: 'Ocean',
        forest: 'Forest',
        night: 'Violet'
    },

    // --- statsUi.js: the statistics screen ---
    stats: {
        empty: 'No training recorded yet.<br><br>Sessions are logged automatically while the robot is connected, one per connection. Nothing to set up.',
        emptyLive: 'The session in progress is saved when you disconnect. Nothing to set up.',
        emptySessions: 'No sessions yet. Play a drill with the robot connected and it will show up here.',
        live: {
            one: 'Training now · {n} drill · {balls} balls',
            other: 'Training now · {n} drills · {balls} balls'
        },
        lastTrained: 'Last training: {when}',
        thisWeek: {
            one: 'This week: {n} session · {balls} balls',
            other: 'This week: {n} sessions · {balls} balls'
        },
        trainingThisWeek: 'Training this week: {time}',
        connectedTime: 'Connected: {time}',
        trainingTime: 'Training: {time}',
        goalProgress: '{done} of {goal} min',
        streak: {
            one: '{n}-day streak',
            other: '{n}-day streak'
        },
        mostPlayed: 'Most played',
        lastDays: 'Last {n} days',
        today: 'Today {time}',
        yesterday: 'Yesterday {time}',
        todayShort: 'today',
        chartRange: '{from} – {to}',
        chartLabel: {
            one: '{date}: {n} drill',
            other: '{date}: {n} drills'
        },
        deleteAll: 'Delete all history',
        showingLast: 'Showing the last {n}.',
        keepingLast: 'Keeping the last {n} sessions.'
    },

    // --- aiUi.js: the assistant panel ---
    // Code keys use dots and word characters only. The call-site scanner in
    // tests/integration.html matches t\(\s*['"]([\w.]+)['"], so a hyphen here
    // would not be seen as this key at all and the placeholder check would go
    // quiet. (Markup keys in index.html may use hyphens; these may not.)
    ai: {
        title: 'AI assistant',
        back: 'Drills',
        // The first thing a new user reads, so it says the two things that
        // matter: you can type as well as talk, and it works with no key.
        // Honest about Tier 0: it reads SHORT COMMANDS on this device. A
        // sentence promised a drill and could come back as half of one.
        empty: 'Say or type a drill. With nothing set up, this reads short commands on this device, with no signal.',
        // Short enough for the 320px composer (134px of room). The old one was
        // cut mid-word at 375, and the full sentences are the chips below.
        placeholder: 'e.g. short cut serve',
        ask: 'Ask the AI',
        listening: 'Listening…',
        thinking: 'Thinking…',
        tierLocal: 'Read on this device',
        tierModel: 'Answered by the model',
        step: 'Step {n}',
        // Three example sentences, one tap from a drill. tests/ai.test.mjs
        // parses all of them in both languages at 100% coverage, so a chip
        // cannot rot into a sentence the vocabulary does not read.
        example1: 'short cut serve',
        example2: 'drive forehand, loop backhand',
        example3: 'push backhand, drive forehand',
        // The chip means "no preset matched, the app built the ball". It used
        // to say "generated", which reads as "the model made it up" - false
        // with no model configured, and not what happened anyway.
        generated: 'no preset',
        // The four number columns of a step read as a data row; label them.
        metaSpeed: 'Speed {n}',
        metaSpin: 'Spin {n}',
        notUnderstood: 'I could not read “{text}”. Try a short command like “short cut serve”, or ask the model.',
        // The same sentence with no model tier to point at. "or ask the model"
        // names a button that cannot work, so it is not said at all.
        notUnderstoodNoModel: 'I could not read “{text}”. Try a short command like “short cut serve”, or set up the model to ask in your own words.',
        // The row under the composer, present only while no key is set. It says
        // both halves on purpose: what still works without a key, and what does
        // not. A row that only announced the absence would read as a warning
        // about the feature rather than an answer to "why is this limited?".
        modelUnset: 'The model is not set up. Drills this device can read still work.',
        modelSetUp: 'Set up the model',
        chipFrom: 'using “{name}”',
        traceTool: 'called {name}',
        presetsFound: {
            one: '{n} preset looked at',
            other: '{n} presets looked at'
        },
        // Press-and-hold microphone, for the API path.
        holdToTalk: 'Hold to talk',
        // Spoken input is never guessed at, so without a text model it says so.
        voiceNeedsModel: 'Speaking needs a text model, and none is set up. Nothing is guessed at — set one up in Settings and speak freely.',
        // The one line under the composer that explains the DISABLED mic. A
        // `title` is a hover tooltip on a desktop and nothing at all on a phone.
        micNeedsModel: 'The microphone needs the model set up: what you say is never guessed at.',
        voiceTranscribing: 'Listening\u2026',
        voiceNoRecord: 'This browser cannot record audio, so the microphone is off. Type the drill instead \u2014 everything else works the same.',
        wakeNeedsBrowser: 'The wake word needs the browser\u2019s microphone. With a voice model set, the mic records and sends the clip instead, so there is nothing listening for a phrase. Use a different voice model in Settings to get the wake word back.',
        chipGenerated: {
            one: '{n} ball generated',
            other: '{n} balls generated'
        },
        play: 'Play',
        openEditor: 'Open in editor',
        save: 'Save',
        discard: 'Discard',
        rename: 'Rename',
        needConnection: 'Connect the robot to play a drill.',
        needKey: 'The model needs an API key. Add one in Settings → AI assistant.',
        offline: 'The model needs a connection. Everything else still works.',
        voiceCloud: 'Speech recognition needs a connection in this browser.',
        voiceUnsupported: 'This browser cannot listen. Type the drill instead - everything else works the same.',
        voiceNothingHeard: 'Nothing was heard on the recording.',
        voiceErrorGeneric: 'Voice input did not work. Type the drill instead.',
        voiceErrorNotAllowed: 'Microphone access was refused. Allow it, or type the drill.',
        voiceErrorNoMic: 'No microphone was found.',
        voiceErrorNetwork: 'Speech recognition needs a connection.',
        voiceErrorLanguage: 'This browser does not speak that language.',
        wake: 'Wake word',
        wakeDesc: 'Keep the microphone open and act only when you say one of these. Works while Nova is on screen - a browser stops listening when the app is closed or the screen is off.',
        wakePhrases: 'Wake phrases',
        wakePhrasesDesc: 'Comma separated. The first one is the most specific.',
        wakeArmed: 'Listening for “{phrase}”',
        wakeHeard: 'Heard you',
        wakeNothing: 'Heard “{phrase}” — say the drill after it.',
        armMic: 'Keep the mic open',
        arming: 'Microphone open. Say the wake word, or tap to close.',
        disarmed: 'Microphone closed',
        screenLock: 'Keep the screen on',
        screenLockDesc: 'Stops the phone sleeping while the assistant is open. It also keeps the microphone alive, which is what the wake word needs.',
        screenLockUnsupported: 'This browser cannot keep the screen on.',
        screenLockDenied: 'The browser would not grant it; the screen will sleep as usual.',
        confirmDiscard: 'Throw this draft away?',
        clearCategory: 'Clear the AI category',
        confirmClearCategory: 'Delete every drill the assistant built? This cannot be undone.',
        promptRename: 'Name for this drill:',
        // The spoken readout, one sentence per step. Built from the same
        // vocabulary the parser matched on, so the words the user said are the
        // words they hear back.
        readout: 'Step {n} — {label}.',
        readoutFrom: 'Step {n} — {label}, from the preset “{name}”.',
        readoutTail: '{reps} reps, {bpm} bpm.',
        role: {
            serve: 'serve',
            push: 'push',
            drive: 'drive',
            loop: 'loop',
            block: 'block'
        },
        rot: {
            top: 'topspin',
            back: 'backspin',
            side: 'sidespin',
            flat: 'flat'
        },
        // Sidespin is a NAME, not a machine setting: the robot can only spin
        // top or back, and sidespin happens by turning its head by hand.
        sideSpinManual: 'sidespin - turn the head by hand',
        sideSpinManualTo: 'sidespin to the {where} - turn the head by hand',
        sideSpinChip: 'head by hand',
        sideSpinChipTo: 'head by hand, {where}',
        sideSpinWhy: 'The robot cannot spin sideways on its own. Turn its head by hand before this step.',
        side: {
            bh: 'backhand',
            center: 'the middle',
            fh: 'forehand'
        },
        strength: {
            low: 'soft',
            high: 'strong'
        }
    },

    // --- showToast() calls, everywhere ---
    toast: {
        default: 'Notification',
        installing: 'Installing Nova…',
        // A statement, not an instruction: "Device not connected" told someone
        // at a table what the world looks like instead of what to do about it.
        notConnected: 'Connect the robot to play a drill.',
        connectAndPlay: 'Connecting… the drill starts when the robot is ready',
        pendingExpired: 'The robot did not connect, so the drill did not start. Tap ▶ to try again.',
        favouriteAdded: 'Added to favorites',
        favouriteRemoved: 'Removed from favorites',
        favouritesFull: 'Favorites are full ({max}). Remove one first.',
        configSaved: 'Settings saved',
        openDrillFirst: 'Open a drill first',
        presetNotFound: 'Preset not found',
        drillMissing: 'That drill no longer exists',
        ballDeleted: 'Ball deleted',
        drillFull: 'Drill is full ({max} balls)',
        onlyLeft: 'Only {n} more balls fit in this drill',
        ballsAdded: {
            one: '+{n} ball from “{name}”',
            other: '+{n} balls from “{name}”'
        },
        // One step per combination, in order.
        stepsAdded: {
            one: '{n} step from “{name}”',
            other: '{n} steps from “{name}”'
        },
        // ONE step holding every combination; the runner picks one at random
        // on each repetition. The old "+1 ball" for this was simply wrong.
        variantsAdded: {
            one: '1 step with {n} variant from “{name}”',
            other: '1 step with {n} variants from “{name}”'
        },
        scatterLimit: 'The limit is {n} for this Drop position',
        cannotDeleteLastBall: 'Cannot delete last ball',
        enterAName: 'Enter a name',
        nameTooLong: 'Name too long (max 40 characters)',
        nameTooLong25: 'Name too long (max 25 characters)',
        nameTooLong30: 'Name too long (max 30 characters)',
        // The tab is called "Custom A", so a toast saying "A" names nothing.
        bankFull: 'Custom {bank} is full!',
        bankFullMax100: 'That custom set is full (max 100)!',
        categoryFull: 'Category is full (max 100)',
        savedTo: 'Saved to Custom {bank}',
        movedTo: 'Moved to Custom {bank}',
        created: 'Created {name}',
        drillDeleted: 'Drill deleted',
        renamed: 'Renamed',
        testBallFired: 'Test ball fired',
        testFailed: 'Test failed',
        noActiveBalls: 'No active balls',
        noActiveBallsToPlay: 'no active balls to play',
        testingDrill: 'Testing the drill…',
        shareFailed: 'Share failed. Check network.',
        givePresetName: 'Give the preset a name',
        presetSaved: 'Preset “{name}” saved',
        presetDeleted: '“{name}” deleted',
        presetsExported: 'Presets exported',
        presetsImported: 'Imported {added} new, {updated} updated',
        nothingNewToImport: 'Nothing new to import',
        noPresetsInFile: 'No presets found in file',
        importFailed: 'Import failed',
        aiSaved: 'Saved to the AI tab',
        aiCleared: 'AI drills cleared',
        aiMoved: 'Moved to Custom {bank}',
        presetsReset: 'Presets reset to defaults',
        maxPerAxis: 'Max 6 per axis',
        sessionDeleted: 'Session deleted',
        sessionNotFound: 'Session not found',
        historyDeleted: 'History deleted',
        savedAsDefault: 'Saved as default',
        restored: 'Restored',
        statsReset: 'Statistics reset',
        goalReached: 'Goal reached: {n} min',
        remoteDetected: 'Remote detected',
        drillsImported: 'Imported successfully',
        drillsImportFailed: 'Import failed',
        invalidCode: 'Invalid code (must be 6 characters)',
        searching: 'Searching…',
        codeNotFound: 'Code not found',
        importedTo: 'Imported to Custom {bank}',
        downloadError: 'Download error'
    },

    // --- prompt() captions ---
    prompt: {
        newDrillName: 'Enter a name for the new drill:',
        renameDrill: 'Rename drill:',
        shareCopy: 'Drill shared! Copy this code:'
    },

    // --- confirm() messages ---
    confirm: {
        deleteDrill: 'Delete this drill?',
        // The × used to throw away every unsaved edit with no warning.
        discardChanges: 'Discard the changes to this drill?',
        deletePreset: 'Delete the preset “{name}”?',
        resetPresets: 'Replace the preset library with the shipped defaults? Presets already used in drills are not affected.',
        saveAsDefault: 'Save the current drills as your default?',
        restoreSaved: 'Restore saved defaults?',
        restoreFactory: 'Restore factory settings?',
        factoryReset: 'WARNING: Delete ALL saved data and return to original factory state?',
        resetStats: 'Reset stats? This clears the lifetime counters and all training history.',
        deleteSession: 'Delete this training session? This cannot be undone.',
        deleteAllSessions: 'Delete all training history? This cannot be undone.'
    },

    // --- alert() after a successful share ---
    alert: {
        shareSuccess: 'Drill shared!\n\nCode: {code}\n\n(Copied to clipboard)'
    },

    // --- index.html: aria-labels and tooltips that are not visible text ---
    a11y: {
        backToDrills: 'Back to drills',
        backToSettings: 'Back to settings',
        // The hamburger had no accessible name at all.
        mainMenu: 'Main menu',
        deleteDrill: 'Delete',
        deletePreset: 'Delete preset',
        deleteSessionFrom: 'Delete session from {when}',
        deleteSessionTitle: 'Delete this session',
        createNewDrill: 'Create New Drill',
        dragToReorder: 'Drag to reorder',
        swapBalls: 'Swap these two balls',
        playDrill: 'Play drill',
        editDrill: 'Edit drill',
        installApp: 'Install Nova',
        star1: 'One star: the easiest level',
        star2: 'Two stars: a little more speed and spin',
        star3: 'Three stars: the fastest level and the most spin',
        openAi: 'Open the AI assistant',
        talk: 'Talk to the assistant',
        send: 'Send what you typed',
        // The stop control covers the spoken reply, the in-flight model turn and
        // an open recording, so it says all three.
        stop: 'Stop the assistant',
        // The − / + pair on every editor field is a control with no visible
        // label, so its name has to say what it changes.
        decrease: 'Decrease {name}',
        increase: 'Increase {name}',
        // The editor title is a button: its name has to say what tapping does
        // and keep the visible drill name, which is what voice control says.
        renameDrillName: 'Rename {name}',
        // Preset axis rows have no visible label of their own, only the axis
        // title above them.
        axisLabel: '{axis} {n}: name',
        axisValue: '{axis} {n}: value'
    },

    placeholder: {
        myNewDrill: 'My New Drill',
        presetName: 'Preset name',
        label: 'Label',
        shareCode: 'ABC123'
    }
};
