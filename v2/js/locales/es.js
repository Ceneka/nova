/**
 * Español.
 *
 * Same keys as `en.js`, in the same order, so the two files can be diffed by
 * eye and the integration suite can walk both and fail on a gap.
 *
 * The vocabulary is fixed. One concept, one word, everywhere in this file -
 * the table in AGENTS.md ("Translations") is the same list, and a new string
 * that uses a different word for one of these is a bug:
 *
 *   drill    -> ejercicio   "ejercicio" is what a coach calls a routine; the
 *                          English word survives only inside the brand name
 *                          ("Nova Drill"), never in a sentence.
 *   preset   -> preset       Widely used untranslated in Spanish software, and
 *                          the term matches the JSON/CSV files on disk.
 *   speed    -> velocidad
 *   spin     -> efecto       "Efecto" is the standard table-tennis word, and it
 *                          is what a player expects to read over a number.
 *   sidespin -> efecto lateral  The robot has no gear for it: turning its head
 *                          by hand is the only way, and the copy says so.
 *   drop     -> lateral      In this app Drop is the *lateral* placement, not
 *                          the height. "Lateral" names the axis without
 *                          colliding with "posición", which is the robot's
 *                          nine-square grid and nothing else.
 *   ball     -> pelota       Rioplatense says "pelota" for table tennis;
 *                          "bola" reads Peninsular (and means other things),
 *                          so every count, button and toast uses "pelota".
 *   reps     -> reps         Left as the abbreviation coaches already use.
 *   loop     -> Loop         The stroke name stays: "loop" is the term in use
 *                          on Spanish tables, and translating it to "globo"
 *                          would not match what players say out loud.
 *   drive    -> drive        A forehand stroke, not "golpe" (any hit) and not
 *                          "derecha" (a side).
 *   set      -> Personal A/B/C  Never "banco" and never a bare letter.
 *
 * TOP and CORTE are the two spin capsules. "top" is the word players say; the
 * machine's other spin is "cortado", so "CORTE" reads as the spin where "BACK"
 * reads as "atrás" in Spanish. The stored ball type is still `'back'` - only
 * the label moves.
 *
 * The imperatives are voseo ("tocá", "elegí", "probá", "acá"), because the
 * audience is a club player in Argentina. A "tú" form is as wrong here as an
 * English word.
 */

import { APP_VERSION } from '../changelog.js';

export const es = {
    app: {
        title: 'Nova Drill | Tenisdemesa.ar',
        // The narrow form of the name, for a header too small for the full one.
        // A brand mark, so identical in both languages - see AGENTS.md.
        shortTitle: 'Nova'
    },

    // --- index.html: the hamburger menu and the header ---
    menu: {
        drill: 'Ejercicio',
        downloadDrill: 'Descargar ejercicio',
        exportDrills: 'Exportar ejercicios',
        importDrills: 'Importar ejercicios',
        settings: 'Ajustes',
        about: 'Acerca de',
        statistics: 'Estadísticas',
        ai: 'Asistente IA'
    },

    // --- index.html: the tabs above the drill list ---
    tab: {
        basic: 'Básico',
        combined: 'Combinados',
        complex: 'Complejos',
        'custom-a': 'Personal A',
        'custom-b': 'Personal B',
        'custom-c': 'Personal C',
        // "IA" is the Spanish abbreviation, so it only lives here; English
        // says "AI" (see en.js, where the tab used to read IA too).
        ia: 'IA'
    },

    // --- ui.js: the connection card, and index.html controls on it ---
    status: {
        disconnected: 'Desconectado',
        connected: 'Conectado',
        connecting: 'Conectando…',
        picking: 'Elegí tu robot…',
        authorising: 'Autorizando…',
        failed: 'Error de conexión'
    },

    // --- index.html: the control card and the footer ---
    label: {
        count: 'Cantidad',
        timeSeconds: 'Tiempo (s)',
        pauseSeconds: 'Pausa (s)',
        drillSelection: 'Selección de ejercicio',
        shareCode: 'Código para compartir',
        selectDestination: 'Elegir destino',
        drillNameMax40: 'Nombre (máx. 40 caracteres)',
        runSetup: 'Ajustes de sesión',
        ballLevel: 'Dificultad',
        robotPosition: 'Posición del robot',
        mode: 'Modo',
        positionShort: 'Pos {n}',
        repsShort: '{n} reps',
        timeShort: 'Tiempo {n}s',
        pauseShort: 'Pausa {n}s',
        // Series con descanso. La forma larga multiplica: "3×10 reps"/"3×60s",
        // y el descanso es "Desc. 45s". Reemplazan a la pausa en la línea
        // colapsada cuando hay series, porque las tres no entran a 375px.
        sets: 'Series',
        restSeconds: 'Descanso (s)',
        repsSets: '{sets}×{n} reps',
        timeSets: '{sets}×{n}s',
        restShort: 'Desc. {n}s',
        setsHint: 'Cada serie juega la cantidad de arriba; el descanso va entre series.',
        starsHint: 'Más estrellas: más velocidad y efecto.',
        // Modificadores de reproducción: el espejo para zurdos y el ajuste de
        // la mesa. Se aplican al mandar la bola y nunca reescriben el
        // ejercicio; las formas cortas son las marcas del resumen plegado.
        mirror: 'Zurdo (espejo)',
        mirrorHint: 'Espeja revés y derecha. Los nombres de los ejercicios no cambian.',
        mirrorShort: 'Zurdo',
        calibration: 'Calibración',
        calibrationHint: 'Corre todos los tiros de esta mesa. Queda solo en este teléfono.',
        calibrationShort: 'Cal',
        // El chip de la fila del ejercicio. Antes era un punto de 6px pintado
        // encima del lápiz, que no decía nada en palabras.
        lastPlayed: 'Último'
    },

    // --- index.html + main.js: la grilla de nueve posiciones del robot, como
    //     la dibuja la app del fabricante: fondo arriba, la red abajo, y los
    //     nombres desde el punto de vista del JUGADOR, mirando al robot. ---
    position: {
        net: 'Red',
        you: 'Vos',
        hint: 'Dónde está el robot, visto desde tu lado. El 8 es la posición normal.',
        9: 'Fondo, izquierda',
        8: 'Fondo, centro',
        7: 'Fondo, derecha',
        6: 'Medio, izquierda',
        5: 'Medio, centro',
        4: 'Medio, derecha',
        3: 'Red, izquierda',
        2: 'Red, centro',
        1: 'Red, derecha'
    },

    // --- index.html + main.js: el ajuste de la mesa. Dos números que corrigen
    //     lo que este modelo supone contra lo que la mesa hace de verdad; una
    //     muesca de profundidad son 3 unidades de altura lejos de la línea. ---
    calibration: {
        depthAxis: 'Más corto · Más largo',
        lateralAxis: 'Izquierda · Derecha',
        shorter: 'Más corto',
        longer: 'Más largo',
        left: 'Izquierda',
        right: 'Derecha',
        reset: 'Restablecer'
    },

    mode: {
        reps: 'Reps',
        time: 'Tiempo'
    },

    // --- index.html: button captions ---
    action: {
        connect: 'Conectar',
        disconnect: 'Desconectar',
        retry: 'Reintentar',
        save: 'Guardar',
        saveAs: 'Guardar como',
        saveDrill: 'Guardar',
        downloadImport: 'Descargar e importar',
        test: 'Probar',
        delete: 'Eliminar',
        remove: 'Quitar',
        close: 'Cerrar',
        open: 'Abrir',
        import: 'Importar',
        export: 'Exportar',
        reset: 'Restablecer',
        restore: 'Restaurar',
        erase: 'Borrar',
        install: 'Instalar',
        newPreset: '+ Nuevo preset',
        savePreset: 'Guardar preset',
        // Un interruptor que muestra su estado, no una acción: "Sí" en el
        // botón se lee como "está activado", y entra en los 74px que la fila
        // le deja a 320px, donde "Desactivado" la partiría en dos líneas.
        on: 'Sí',
        off: 'No',
        undo: 'Deshacer'
    },

    // --- index.html: modal titles ---
    modal: {
        importDrill: 'Importar ejercicio',
        saveAsNew: 'Guardar como nuevo',
        ballPresets: 'Presets de pelota',
        newPreset: 'Nuevo preset',
        editPreset: 'Editar preset',
        about: 'Acerca de',
        sessionSummary: 'Resumen de la sesión'
    },

    // --- runner.js + index.html: the run overlay ---
    run: {
        getReady: 'PREPÁRATE',
        go: '¡YA!',
        remaining: 'RESTANTE',
        pause: 'PAUSA',
        resume: 'SEGUIR',
        stop: 'PARAR',
        startNow: 'EMPEZAR YA',
        paused: 'EN PAUSA',
        done: 'LISTO',
        repeat: 'REPETIR',
        close: 'CERRAR',
        time: 'TIEMPO',
        // El número del anillo cuenta PASADAS por toda la secuencia, y en
        // inglés eso es "rounds". Decía "series" - la misma palabra que usa
        // SERIE 1/3 para los sets del entrenamiento, dos líneas más arriba en
        // la misma pantalla - así que "40 SERIES" y "Serie 1/3" parecían la
        // misma cantidad. Son dos: las series son los bloques con descanso
        // (`setsLabel`), las rondas son las repeticiones dentro de una serie.
        unitSeries: { one: 'ronda', other: 'rondas' },
        unitBalls: { one: 'pelota', other: 'pelotas' },
        unitTime: 'restante',
        // El descanso se dice dos veces a propósito: la línea de estado dice
        // DESCANSO y la frase debajo dice qué serie viene. "Serie" es el set y
        // se queda así: la unidad de arriba pasó a ser "ronda".
        rest: 'DESCANSO',
        skipRest: 'SEGUIR YA',
        nextSet: 'Serie {n} de {total} a continuación',
        setsLabel: 'Serie {n}/{total}',
        setsDone: { one: '{n} serie', other: '{n} series' },
        linkLost: 'Se cortó la conexión con el robot'
    },

    // --- js/cue.js: lo que dicen los pitidos, en palabras para el lector ---
    cue: {
        getReady: 'Preparate',
        started: 'Ejercicio empezado',
        paused: 'Ejercicio en pausa',
        resumed: 'Ejercicio reanudado',
        rested: 'Descanso entre series',
        nextSet: 'Siguiente serie',
        done: 'Ejercicio terminado',
        linkLost: 'Se cortó la conexión con el robot'
    },

    // --- index.html: the session summary pills ---
    summary: {
        complete: '¡Sesión de entrenamiento completada!',
        topDrills: 'Lo más jugado de la sesión',
        trainingTime: 'Tiempo de entrenamiento: {time}'
    },

    // --- index.html: the About modal ---
    about: {
        viewOnGithub: 'Ver en GitHub',
        siteBlurb: 'Encontrá torneos de tenis de mesa en toda la Argentina.',
        thanks: 'Continuación independiente de la app Nova original. Gracias a su autor por el trabajo en el que se apoya.',
        originalProject: 'Ver el proyecto original',
        whatsNew: 'Novedades'
    },

    // The text itself is in js/changelog.js.
    changelog: {
        title: 'Novedades',
        version: 'Versión {version}'
    },

    // --- ui.js: the footer counter ---
    footer: {
        totals: 'Pelotas: {balls} | Ejercicios: {drills}',
        version: `Versión ${APP_VERSION}`
    },

    // --- bluetooth.js: los mensajes de una conexion fallida ---
    ble: {
        pickerFailed: 'No se pudo abrir el selector de dispositivos',
        unsupported: 'Este navegador no puede hablar con el robot. Abrí la app en Chrome en Android o en Bluefy en iPhone.',
        noAnswer: 'El robot no respondió. Acercalo, fijate que esté encendido y probá de nuevo.',
        noAuthorise: 'Conectado al robot, pero no terminó la autorización. Probá de nuevo.',
        alreadyConnected: 'Ese robot sigue conectado en otra pestaña. Desconectalo y probá de nuevo.',
        notNova: 'Ese dispositivo no parece un robot Nova.',
        noService: 'El robot respondió, pero no ofreció el servicio Nova. Fijate que elegiste el dispositivo correcto.',
        generic: 'No se pudo conectar: {reason}'
    },

    // --- editor.js: the ball editor ---
    editor: {
        drillName: 'Nombre del ejercicio',
        shareDrill: 'Compartir ejercicio',
        // No es "Aleatorio": lo que mezcla es el orden de los pasos. Las
        // variantes de un paso se eligen al azar igual, y una sola palabra
        // para las dos cosas no decía ninguna.
        random: 'Orden aleatorio',
        testDrill: 'Probar',
        ball: 'Pelota {n}',
        ballOfMax: 'Pelota {n} de {max}',
        variant: 'Variante {n}',
        variantHint: 'Se juega una variante al azar en cada repetición',
        addFromPreset: 'Agregar desde preset',
        duplicateBall: 'Duplicar pelota',
        duplicateLastBall: 'Duplicar la última pelota',
        addVariant: '+ Variante',
        saveBallAsPreset: 'Guardar esta pelota como preset',
        rotation: 'Rotación:',
        // Un ejercicio de fábrica abre uno de los tres niveles guardados; uno
        // propio o de la IA es un solo ejercicio y las estrellas son un
        // modificador de reproducción.
        levelStored: 'Nivel {n} (de fábrica)',
        starsModifier: '{stars} · más velocidad y efecto',
        robot: 'Robot: {position}',
        connectToTest: 'Conectá el robot para probar',
        packetLimit: 'El robot toma {n} pelotas por vez, así que los ejercicios más largos tienen una pausa muy corta.',
        more: 'Más opciones'
    },

    // --- editor.js + presetUi.js: the shared ball fields ---
    field: {
        speed: 'Velocidad',
        spin: 'Efecto',
        height: 'Altura',
        // El eje lateral de la pelota. "Posición" quedó para la grilla del
        // robot, que también se elige en esta pantalla.
        drop: 'Lateral',
        bpm: 'BPM',
        // "BPM" es la única abreviación que quedaba en el formulario y nada la
        // explicaba. Entra como pista en el encabezado del campo; el `title` de
        // la tarjeta y el aria-label del campo dicen lo mismo.
        bpmHint: 'pelotas por minuto',
        reps: 'Reps',
        scatter: 'Dispersión',
        dropHint: 'I/D',
        // Un saque es una altura negativa: la pelota pica en la mitad del
        // robot, pasa la red y vuelve a picar. Nada en pantalla lo decía.
        heightHint: 'Negativo = saque (dos piques)'
    },

    unit: {
        // Compact on purpose: "Efecto" + "Máx. 6" was 87px of text in a 66px
        // field header at 320px, so the hint spilled into the next card.
        max: '\u2264{n}',
        top: 'TOP',
        // El rótulo de la rotación, no la dirección: "BACK" se lee como
        // "atrás" en castellano. El tipo guardado sigue siendo 'back'.
        back: 'CORTE',
        drills: 'Ejercicios',
        balls: 'Pelotas',
        time: 'Tiempo',
        connected: 'Conectado',
        training: 'Entrenamiento',
        minutes: '{n} min',
        sessions: 'Sesiones',
        countDrills: {
            one: '{n} ejercicio',
            other: '{n} ejercicios'
        },
        countBalls: {
            one: '{n} pelota',
            other: '{n} pelotas'
        },
        countCombinations: {
            one: '{n} combinación',
            other: '{n} combinaciones'
        },
    },

    // --- presetUi.js + presets.js: the preset sheet and editor ---
    preset: {
        placement: 'Lateral',
        depth: 'Profundidad',
        // El eje lateral, con la misma palabra que el campo del editor. "Drop"
        // es vocabulario interno y "posición" es la grilla del robot.
        placementAxis: 'Lateral (I/D)',
        placementHint: 'Hacia dónde va la pelota, visto por el que la recibe (diestro): al revés el valor es negativo; a la derecha, positivo.',
        addPlacement: '+ Agregar lateral',
        useStandardPlacements: 'Usar Rev. / Centro / Der.',
        depthAxis: 'Profundidad (Altura)',
        depthHint: 'Hasta dónde lleva la pelota. Usalo para sacar corto / medio / largo desde el mismo saque.',
        addDepth: '+ Agregar profundidad',
        useStandardDepths: 'Usar Corto / Medio / Largo',
        useServeDepths: 'Usar saque corto / medio / largo',
        overrideDrop: 'El lateral base solo lo usa «+ Pelota · 1»: los laterales de abajo definen el resto.',
        overrideHeight: 'La altura base solo lo usa «+ Pelota · 1»: las profundidades de abajo definen el resto.',
        addBallOne: '+ Pelota · 1',
        addVariants: 'Variantes · 1 paso, {n} al azar',
        addSequence: {
            one: 'Secuencia · {n} paso',
            other: 'Secuencia · {n} pasos'
        },
        empty: 'Todavía no hay presets.<br>Creá uno acá, o guardá cualquier pelota del editor de ejercicios como preset.',
        titleOpenDrill: 'Abrí un ejercicio para agregar presets',
        titleDrillFull: 'El ejercicio está lleno ({max} pelotas)',
        bannerOpenDrill: 'Abrí un ejercicio para agregar presets.',
        bannerFull: 'El ejercicio está lleno ({max} pelotas). Quitá alguna para hacer lugar.',
        bannerRoom: 'Quedan {n} pasos en este ejercicio: las secuencias más largas no entran.',
        editTitle: 'Editar preset',
        spot: 'Punto {n}',
        depthLabel: 'Profundidad {n}',
        addsOneBall: 'Agrega 1 pelota',
        addsBalls: 'Agrega {n} pelotas: {placements} × {depths}',
        // Los dos conteos de cada eje, con plural propio: el resumen decía
        // "3 posiciones x 1 profundidades" cada vez que un eje tenía uno solo.
        placementCount: {
            one: '{n} posición',
            other: '{n} posiciones'
        },
        depthCount: {
            one: '{n} profundidad',
            other: '{n} profundidades'
        },
        // El {type} ya llega traducido (`t('unit.*')`, desde `describePreset()`
        // en presets.js): dice TOP / CORTE como la cápsula del editor, no el
        // "BACK" guardado.
        describe: 'Velocidad {speed} · Efecto {spin} · {type} · {bpm} bpm',
        newName: 'Nuevo preset',
        // Solo se muestra; el nombre guardado sigue en inglés (ver
        // presetDisplayName en presets.js).
        builtin: {
            preset_short_under: 'Saque corto cortado',
            preset_long_under: 'Saque largo cortado',
            preset_short_side: 'Saque corto con efecto lateral',
            preset_long_side: 'Saque largo con efecto lateral',
            preset_heavy_push: 'Push cortado',
            preset_safe_push: 'Push seguro',
            preset_fast_drive: 'Drive rápido',
            preset_loop: 'Loop con top'
        }
    },

    // --- i18n.js: the built-in preset axis labels ---
    axis: {
        bh: 'Rev.',
        center: 'Centro',
        fh: 'Der.',
        short: 'Corto',
        mid: 'Medio',
        long: 'Largo'
    },

    // --- i18n.js: factory drill names, composed from these tokens ---
    drill: {
        sep: ' · ',
        stroke: {
            push: 'Saque',
            // "Golpe" es cualquier golpe; el golpe de derecha que este token
            // nombra es el drive, y es la palabra que usa el jugador.
            drive: 'Drive',
            loop: 'Loop'
        },
        side: {
            // Con un espacio adelante: drillDisplayName concatena golpe y lado
            // sin separador, y "Saque(Rev.)" se leía como una clave interna.
            // El inglés conserva "(B)" / "(F)" byte por byte (lo fija el test).
            b: ' (Rev.)',
            f: ' (Der.)'
        },
        word: {
            random: 'Aleatorio',
            all: 'Todo'
        },
        newDrill: 'Nuevo ejercicio',
        sharedDrill: 'Ejercicio compartido',
        noBalls: 'Sin pelotas todavía'
    },

    // --- settingsUi.js: the Settings screen ---
    lang: {
        en: 'English',
        es: 'Español'
    },

    settings: {
        appearance: 'Apariencia',
        language: 'Idioma',
        languageDesc: 'En qué idioma está la aplicación.',
        // El grupo Entrenamiento: los avisos que suenan durante un ejercicio.
        // La clave es `nova_training_prefs` y queda en este dispositivo:
        // describe al teléfono, no al entrenamiento, así que no va al respaldo.
        training: 'Entrenamiento',
        trainingSound: 'Sonidos',
        trainingSoundDesc: 'Un tic en la cuenta regresiva, uno más agudo al arrancar y dos tonos al terminar.',
        trainingVibrate: 'Vibración',
        trainingVibrateDesc: 'Los mismos avisos como una vibración corta, para cuando el teléfono está en silencio.',
        trainingCountdown: 'Cuenta regresiva',
        trainingCountdownDesc: 'Segundos antes de que empiece el ejercicio. 0 empieza de inmediato.',
        trainingGoal: 'Meta de la sesión',
        trainingGoalDesc: 'Tiempo de entrenamiento objetivo por sesión. Desactivada, no avisa.',
        trainingGoalOff: 'Desactivada',
        trainingRemote: 'Control remoto Bluetooth',
        trainingRemoteDesc: 'Funciona con el botón play/pausa de un control multimedia, o con un control de selfie en Android mapeado a F9 con Key Mapper. Un toque pausa o reanuda; dos toques rápidos paran.',
        secondsShort: '{n} s',
        trainingOn: 'Avisos activados',
        trainingOff: 'Silenciado',
        presets: 'Presets',
        drills: 'Ejercicios',
        drillTap: {
            title: 'Al tocar un ejercicio',
            edit: 'Se edita',
            play: 'Se inicia',
            editDesc: 'Abre el editor. El botón de play lo inicia.',
            playDesc: 'Lo inicia. Para editarlo, tocá el lápiz o mantenelo apretado.',
            editNote: 'Tocar para editar',
            playNote: 'Tocar para iniciar'
        },
        exportDrills: 'Exportar ejercicios (CSV)',
        exportDrillsDesc: 'El archivo completo, compatible con otras apps.',
        importDrills: 'Importar ejercicios (CSV)',
        importDrillsDesc: 'Reemplaza tus ejercicios personalizados por los del archivo.',
        statistics: 'Estadísticas',
        app: 'Aplicación',
        data: 'Datos',
        dataNote: 'Borra todo',
        managePresets: 'Gestionar presets',
        presetsInLibrary: '{n} en tu biblioteca',
        exportPresets: 'Exportar presets',
        exportPresetsJsonDesc: 'El JSON guarda todo; el CSV se abre en una planilla.',
        exportPresetsCsvDesc: 'Formato para hoja de cálculo.',
        importPresets: 'Importar presets',
        importPresetsDesc: 'JSON o CSV. Los nombres que ya existen se omiten.',
        resetPresets: 'Restablecer presets',
        resetPresetsDesc: 'Vuelve a los 8 presets incluidos.',
        saveAsDefault: 'Guardar como predeterminado',
        saveAsDefaultDesc: 'Guarda una copia de tus ejercicios actuales para recuperarlos tras un restablecimiento.',
        restoreDefaults: 'Volver a los incluidos',
        restoreDefaultsDesc: 'Vuelve a los ejercicios incluidos, conservando los tuyos.',
        trainingHistory: 'Historial de entrenamiento',
        trainingHistoryDesc: {
            one: '{n} sesión registrada.',
            other: '{n} sesiones registradas.'
        },
        offlineUse: 'Uso sin conexión',
        offlineReady: 'Guardado en este dispositivo. Se abre y funciona sin señal.',
        offlinePreparing: 'Preparando la copia sin conexión…',
        installApp: 'Instalar la app',
        installed: 'Instalada',
        installedDesc: 'Abrí Nova desde tu pantalla de inicio. Funciona sin navegador y sin señal.',
        installableDesc: 'Colocá Nova en tu pantalla de inicio para que se abra como una app normal.',
        installDeclined: 'Ahora no. Tus ejercicios y ajustes están a salvo de todos modos.',
        sessionCount: {
            one: '{n} sesión',
            other: '{n} sesiones'
        },
        // La nota del grupo Aplicación, recortada a 45% de la fila: a 320px
        // "Disponible sin conexión" (137px) no entra en 116px, y "Lista sin
        // conexión" se leía como "lista". Esta sí entra y dice lo mismo.
        offlineReadyShort: 'Funciona sin señal',
        offlinePreparingShort: 'Preparando…',
        // Chrome y Safari lo esconden en menús distintos, y la instrucción de
        // Chrome no existe en un iPhone. Es HTML (data-i18n-html).
        installUnsupported: 'Este navegador no lo ofrece. En Chrome, usá el menú ⋮ → Agregar a la pantalla principal. En iPhone, Compartir → Agregar a inicio.',
        resetStats: 'Restablecer estadísticas',
        resetStatsDesc: '{balls} pelotas · {drills} ejercicios · también borra el historial.',
        factoryReset: 'Restablecer de fábrica',
        factoryResetDesc: 'Borra todo, incluidos los presets.',
        foot: 'Nova Drill | Tenisdemesa.ar · Versión ' + APP_VERSION
    },

    // --- account.js / sync.js: la cuenta de tenisdemesa.ar ---
    //
    // Todo esto es opcional. La app guarda todo en localStorage y funciona sin
    // cuenta, así que esta sección es solo un respaldo y el texto nunca da a
    // entender que la app la necesite.
    account: {
        section: 'Cuenta y respaldo',
        signedInShort: 'Con cuenta',
        signedOutShort: 'Sin cuenta',
        signIn: 'Iniciar sesión',
        signInDesc: 'Opcional: la app funciona sin cuenta. Usá tu cuenta de tenisdemesa.ar para tener un respaldo de tus ejercicios. Te lleva a tenisdemesa.ar y volvés solo.',
        signOut: 'Cerrar sesión',
        signOutDesc: 'Tus ejercicios quedan en este dispositivo. Solo se borra el respaldo.',
        backupNow: 'Respaldar ahora',
        backupNowDesc: 'Envía tus ejercicios, presets e historial a tu cuenta.',
        backupAction: 'Respaldar',
        restore: 'Restaurar respaldo',
        restoreDesc: 'Reemplaza lo que hay en este dispositivo por el último respaldo.',
        backupNever: 'Todavía sin respaldo',
        backupAt: 'Respaldado {when}',
        backupAtShort: 'Respaldo {when}',
        backupFailed: 'No se pudo hacer el respaldo.',
        backupDone: 'Respaldo hecho.',
        restoreNone: 'Todavía no hay ningún respaldo para restaurar.',
        restoreFailed: 'No se pudo restaurar.',
        restoreConfirm: '¿Reemplazar tus ejercicios, presets, historial, idioma y tema por tu último respaldo? Lo que hiciste después del respaldo se pierde.',
        restoreDone: 'Se restauró tu respaldo.',
        needAccount: 'Primero iniciá sesión.',
        // Lo único que alguien podría suponer que el respaldo se lleva.
        keyStaysHere: 'Tu clave de IA queda en este dispositivo y nunca se respalda.'
    },

    // --- ui.js: la pestaña IA ---
    ia: {
        emptyList: 'Todavía no hay nada. Armá un ejercicio en el asistente IA y guardalo, y aparece acá.',
        openAssistant: 'Abrir el asistente',
        meta: 'Creado por el asistente',
        // Los tres botones de la fila dicen A / B / C, así que el sustantivo
        // tiene que estar en pantalla: "Mover a: A" es un destino, "Mover a A"
        // no es nada. Y la pestaña se llama "Personal A", no "A".
        moveLabel: 'Mover a:',
        moveTo: 'Mover a Personal {bank}',
        source: {
            voice: 'Hablado',
            text: 'Escrito',
            model: 'Del modelo'
        }
    },

    // --- ui.js: un set Personal vacío ---
    custom: {
        emptySet: 'Todavía no tenés ejercicios acá. Tocá + para crear uno.'
    },

    // --- favourites.js + ui.js: la estrella del editor y el filtro ★ ---
    favourites: {
        title: 'Favoritos',
        add: 'Agregar a favoritos',
        remove: 'Quitar de favoritos',
        empty: 'Todavía no tenés favoritos. Abrí un ejercicio y tocá la estrella.'
    },

    // --- recent.js + ui.js: el reloj y la lista de jugados recién ---
    recent: {
        title: 'Jugados recién',
        empty: 'Acá van a aparecer los ejercicios que juegues.'
    },

    // --- aiConfig.js + settingsUi.js: la sección del asistente IA ---
    settingsAi: {
        section: 'Asistente IA',
        // Una frase clara antes del primer campo: qué es una clave, quién la
        // da y qué funciona igual sin configurar nada. El formulario arrancaba
        // en "PROVEEDOR / URL BASE / CLAVE DE API" sin decir para qué.
        intro: 'La clave te la da un servicio de IA en el que tengas cuenta: creá la cuenta ahí, copiá la clave y pegala abajo. También podés empezar sin configurar nada: el asistente lee comandos cortos en este dispositivo, sin señal.',
        groupModel: 'Modelo',
        groupVoice: 'Voz',
        // El grupo tiene el bloqueo de pantalla, las respuestas habladas y la
        // memoria: "Cuándo escucha" describía una de las cuatro filas.
        groupBehaviour: 'Comportamiento',
        notConfigured: 'Sin configurar',
        configured: 'Configurado',
        textModel: 'Modelo de texto',
        textModelDesc: 'Opcional. Sin configurar nada, el asistente igual lee los comandos cortos en este dispositivo, sin señal.',
        voiceModel: 'Modelo de voz',
        voiceModelDesc: 'Transcribe lo que decís. Las respuestas habladas siguen usando la voz del navegador, que es gratis y funciona sin señal.',
        followText: 'Usar el modelo de texto también para la voz',
        followTextDesc: 'Sigue lo que tenga el modelo de texto ahora mismo.',
        detach: 'Usar otro modelo de voz',
        following: 'Siguiendo: {model}',
        followingNone: 'Sigue al modelo de texto, que todavía no está configurado.',
        provider: 'Proveedor',
        baseUrl: 'URL base',
        apiKey: 'Clave de API',
        model: 'Modelo',
        fetchModels: 'Ver modelos',
        testConnection: 'Probar conexión',
        speakReplies: 'Leer las respuestas',
        speakRepliesDesc: 'Dice la respuesta en voz alta con la voz del propio navegador.',
        remember: 'Recordar esta conversación',
        rememberDesc: 'Apagado: el historial es de esta sesión y se va al cerrar la pestaña.',
        clearKey: 'Borrar la clave de API',
        clearKeyDesc: 'Olvida la clave en este dispositivo. Todo lo demás queda.',
        // Va debajo del campo mientras está VACÍO. Antes decía "guardada en este
        // dispositivo" al lado de un campo en blanco, que contradice al campo y
        // a la fila "Sin configurar".
        keyEmpty: 'Todavía no hay ninguna clave. Pegala acá cuando la tengas; sin clave, el asistente igual lee órdenes cortas en este dispositivo.',
        keyStored: 'Guardada en este dispositivo y enviada solo a la URL de arriba.',
        keySessionOnly: 'Solo de sesión: la clave queda en memoria y se va al cerrar esta pestaña.',
        keyWarning: 'La clave se guarda en el almacenamiento local de este navegador, que puede leer cualquier script del sitio. Está bien en tu propio teléfono y no está bien en una máquina compartida: ahí usá la opción de solo sesión.',
        sessionOnly: 'Guardar la clave solo en memoria',
        language: 'Idioma de la respuesta',
        languageInherit: 'Igual que la app',
        testing: 'Probando\u2026',
        ok: 'Conectado. El modelo respondió.',
        // Alcanzó el servicio, pero el modelo gastó todo el presupuesto
        // pensando y no envió palabras. Eso no es una conexión fallida.
        // No hay ningún control para subir un límite de tokens en esta app:
        // nombrarlo mandaba a buscar una opción que no existe.
        okSpentBudget: 'Conectado. El modelo se quedó sin espacio para responder (gastó todo el presupuesto pensando). Probá de nuevo o elegí un modelo que conteste más rápido.',
        failed: 'No se pudo conectar con ese servicio',
        noModels: 'Ese servicio no devolvió ningún modelo.',
        modelsLoaded: '{n} modelos cargados',
        cleared: 'Clave de API borrada',
        savedMsg: 'Ajustes de IA guardados'
    },

    provider: {
        openrouter: 'OpenRouter',
        openai: 'OpenAI',
        custom: 'Personalizado'
    },

    // --- settingsUi.js: the theme cards ---
    theme: {
        standard: 'Mesa',
        ocean: 'Océano',
        forest: 'Bosque',
        night: 'Violeta'
    },

    // --- statsUi.js: the statistics screen ---
    stats: {
        empty: 'Todavía no hay entrenamiento registrado.<br><br>Las sesiones se registran solas mientras el robot está conectado, una por cada vez que conectás el robot. No hay nada que configurar.',
        emptyLive: 'La sesión en curso se guarda cuando te desconectás. No hay nada que configurar.',
        emptySessions: 'Todavía no hay sesiones. Jugá un ejercicio con el robot conectado y va a aparecer acá.',
        live: {
            one: 'Entrenando ahora · {n} ejercicio · {balls} pelotas',
            other: 'Entrenando ahora · {n} ejercicios · {balls} pelotas'
        },
        lastTrained: 'Último entrenamiento: {when}',
        thisWeek: {
            one: 'Esta semana: {n} sesión · {balls} pelotas',
            other: 'Esta semana: {n} sesiones · {balls} pelotas'
        },
        trainingThisWeek: 'Entrenamiento esta semana: {time}',
        connectedTime: 'Conectado: {time}',
        trainingTime: 'Entrenamiento: {time}',
        goalProgress: '{done} de {goal} min',
        streak: {
            one: 'Racha de {n} día',
            other: 'Racha de {n} días'
        },
        mostPlayed: 'Más jugados',
        lastDays: 'Últimos {n} días',
        today: 'Hoy {time}',
        yesterday: 'Ayer {time}',
        todayShort: 'hoy',
        chartRange: '{from} – {to}',
        chartLabel: {
            one: '{date}: {n} ejercicio',
            other: '{date}: {n} ejercicios'
        },
        deleteAll: 'Eliminar todo el historial',
        showingLast: 'Mostrando las últimas {n}.',
        keepingLast: 'Se conservan las últimas {n} sesiones.'
    },

    // --- aiUi.js: el panel del asistente ---
    ai: {
        title: 'Asistente IA',
        back: 'Ejercicios',
        // Honesto sobre el Tier 0: lee COMANDOS CORTOS en este dispositivo.
        // Prometer "un ejercicio" devolvía medio ejercicio y el cartel seguía
        // diciendo que se había leído entero.
        empty: 'Decí o escribí un ejercicio. Sin configurar nada, esto lee comandos cortos en este dispositivo, sin señal.',
        // Corto para entrar en el compositor de 375px Y en el de 320, donde
        // quedan 134px: el anterior medía 341 y se cortaba a mitad de palabra,
        // y usaba la abreviatura inglesa "push b". Las frases completas están
        // en los chips de abajo.
        placeholder: 'ej. saque corto',
        ask: 'Preguntarle a la IA',
        listening: 'Escuchando…',
        thinking: 'Pensando…',
        tierLocal: 'Leído en este dispositivo',
        tierModel: 'Respondido por el modelo',
        step: 'Paso {n}',
        // Tres frases de ejemplo, a un toque de un ejercicio. tests/ai.test.mjs
        // las parsea en los dos idiomas al 100%, así que un chip no puede
        // quedar como una frase que el vocabulario no lee.
        example1: 'saque cortado corto al revés',
        example2: 'drive a la derecha, loop al revés',
        example3: 'push revés, drive derecha',
        // El chip significa "no encontré un preset, la app armó la pelota".
        // "generado" se lee como "lo inventó el modelo", que es falso sin
        // modelo configurado y no es lo que pasó igual.
        generated: 'sin preset',
        // Las cuatro columnas de números se leían como una fila de datos.
        metaSpeed: 'Vel. {n}',
        metaSpin: 'Efecto {n}',
        notUnderstood: 'No pude leer «{text}». Probá un comando corto como «saque cortado corto al revés», o preguntale al modelo.',
        // Sin modelo al que apuntar, la frase anterior ofrece algo que no
        // funciona. Esta dice la verdad y deja el camino de siempre.
        notUnderstoodNoModel: 'No pude leer «{text}». Probá un comando corto como «saque cortado corto al revés», o configurá el modelo para preguntarle con tus propias palabras.',
        // La fila bajo el compositor, presente solo mientras no haya clave.
        modelUnset: 'El modelo no está configurado. Los ejercicios que este dispositivo puede leer siguen funcionando.',
        modelSetUp: 'Configurar el modelo',
        chipFrom: 'usando «{name}»',
        traceTool: 'usó {name}',
        presetsFound: {
            one: '{n} preset comparado',
            other: '{n} presets comparados'
        },
        // Micrófono de presionar-y-mantener, para la ruta por API.
        holdToTalk: 'Mantené presionado para hablar',
        // La voz nunca se adivina, así que sin modelo de texto lo dice.
        voiceNeedsModel: 'Hablar necesita un modelo de texto y no hay ninguno configurado. No se adivina nada: configurá uno en Ajustes y hablá con tranquilidad.',
        // La línea bajo el compositor que explica el micrófono DESACTIVADO. Un
        // `title` es un tooltip de escritorio y nada en un teléfono.
        micNeedsModel: 'El micrófono necesita el modelo configurado: lo que decís nunca se adivina.',
        voiceTranscribing: 'Escuchando…',
        voiceNoRecord: 'Este navegador no puede grabar audio, así que el micrófono está apagado. Escribí el ejercicio en su lugar — todo lo demás funciona igual.',
        wakeNeedsBrowser: 'La palabra de activación necesita el micrófono del navegador. Con un modelo de voz configurado, el micrófono graba y manda lo que decís, así que no queda nada escuchando una frase. Usá otro modelo de voz en Ajustes para recuperar la palabra de activación.',
        chipGenerated: {
            one: '{n} pelota generada',
            other: '{n} pelotas generadas'
        },
        play: 'Jugar',
        openEditor: 'Abrir en el editor',
        save: 'Guardar',
        discard: 'Descartar',
        rename: 'Renombrar',
        needConnection: 'Conectá el robot para jugar un ejercicio.',
        needKey: 'El modelo necesita una clave de API. Agregala en Ajustes → Asistente IA.',
        offline: 'El modelo necesita conexión. Todo lo demás sigue funcionando.',
        voiceCloud: 'En este navegador, el reconocimiento de voz necesita conexión.',
        voiceUnsupported: 'Este navegador no puede escuchar. Escribí el ejercicio: todo lo demás funciona igual.',
        voiceNothingHeard: 'No se oyó nada en la grabación.',
        voiceErrorGeneric: 'La entrada por voz no funcionó. Escribí el ejercicio.',
        voiceErrorNotAllowed: 'Se denegó el acceso al micrófono. Permitilo, o escribí el ejercicio.',
        voiceErrorNoMic: 'No se encontró ningún micrófono.',
        voiceErrorNetwork: 'El reconocimiento de voz necesita conexión.',
        voiceErrorLanguage: 'Este navegador no habla ese idioma.',
        wake: 'Palabra de activación',
        wakeDesc: 'Mantiene el micrófono abierto y actúa solo cuando decís una de estas. Funciona con Nova en pantalla: el navegador deja de escuchar cuando cerrás la app o se apaga la pantalla.',
        wakePhrases: 'Frases de activación',
        wakePhrasesDesc: 'Separadas por comas. La primera es la más específica.',
        wakeArmed: 'Escuchando «{phrase}»',
        wakeHeard: 'Te escuché',
        wakeNothing: 'Escuché «{phrase}»: decí el ejercicio después.',
        armMic: 'Mantener el micrófono abierto',
        arming: 'Micrófono abierto. Decí la palabra de activación, o tocá para cerrar.',
        disarmed: 'Micrófono cerrado',
        screenLock: 'Mantener la pantalla encendida',
        screenLockDesc: 'Evita que el teléfono se duerma mientras el asistente está abierto. También mantiene vivo el micrófono, que es lo que necesita la palabra de activación.',
        screenLockUnsupported: 'Este navegador no puede mantener la pantalla encendida.',
        screenLockDenied: 'El navegador no lo concedió; la pantalla se va a dormir como siempre.',
        confirmDiscard: '¿Descartar este borrador?',
        clearCategory: 'Vaciar la categoría IA',
        confirmClearCategory: '¿Eliminar todos los ejercicios que armó el asistente? Esto no se puede deshacer.',
        promptRename: 'Nombre para este ejercicio:',
        readout: 'Paso {n} — {label}.',
        readoutFrom: 'Paso {n} — {label}, del preset «{name}».',
        readoutTail: '{reps} repeticiones, {bpm} bpm.',
        role: {
            serve: 'saque',
            push: 'push',
            drive: 'drive',
            loop: 'loop',
            block: 'bloqueo'
        },
        rot: {
            top: 'top',
            back: 'cortado',
            side: 'lateral',
            flat: 'plano'
        },
        // El sidespin es un NOMBRE, no una máquina: el robot solo gira top o
        // back, y el sidespin sale girando la cabeza a mano.
        sideSpinManual: 'efecto lateral: girá la cabeza a mano',
        sideSpinManualTo: 'efecto lateral {where}: girá la cabeza a mano',
        sideSpinChip: 'cabeza a mano',
        sideSpinChipTo: 'cabeza a mano, {where}',
        sideSpinWhy: 'El robot no puede dar efecto lateral por su cuenta. Girale la cabeza a mano antes de este paso.',
        side: {
            bh: 'al revés',
            center: 'al medio',
            fh: 'a la derecha'
        },
        strength: {
            low: 'suave',
            high: 'fuerte'
        }
    },

    // --- showToast() calls, everywhere ---
    toast: {
        default: 'Notificación',
        installing: 'Instalando Nova…',
        // Una instrucción, no un estado: "Dispositivo no conectado" describía el
        // mundo en vez de decir qué hacer.
        notConnected: 'Conectá el robot para jugar un ejercicio.',
        connectAndPlay: 'Conectando… el ejercicio arranca cuando el robot esté listo',
        pendingExpired: 'El robot no se conectó, así que el ejercicio no arrancó. Tocá ▶ para probar de nuevo.',
        favouriteAdded: 'Agregado a favoritos',
        favouriteRemoved: 'Quitado de favoritos',
        favouritesFull: 'Favoritos llenos ({max}). Quitá uno primero.',
        configSaved: 'Ajustes guardados',
        ballDeleted: 'Pelota eliminada',
        openDrillFirst: 'Abrí un ejercicio primero',
        presetNotFound: 'Preset no encontrado',
        drillMissing: 'Ese ejercicio ya no existe',
        drillFull: 'El ejercicio está lleno ({max} pelotas)',
        onlyLeft: 'Solo caben {n} pelotas más en este ejercicio',
        ballsAdded: {
            one: '+{n} pelota de «{name}»',
            other: '+{n} pelotas de «{name}»'
        },
        stepsAdded: {
            one: '{n} paso de «{name}»',
            other: '{n} pasos de «{name}»'
        },
        variantsAdded: {
            one: '1 paso con {n} variante de «{name}»',
            other: '1 paso con {n} variantes de «{name}»'
        },
        scatterLimit: 'El límite es {n} para esta posición lateral',
        cannotDeleteLastBall: 'No se puede eliminar la última pelota',
        enterAName: 'Escribí un nombre',
        nameTooLong: 'Nombre demasiado largo (máx. 40 caracteres)',
        nameTooLong25: 'Nombre demasiado largo (máx. 25 caracteres)',
        nameTooLong30: 'Nombre demasiado largo (máx. 30 caracteres)',
        // El nombre de la pestaña, no el "banco" interno ni una letra sola: un
        // toast que dice "A" no dice a qué.
        bankFull: '¡Personal {bank} está lleno!',
        bankFullMax100: '¡Esa categoría Personal está llena (máx. 100)!',
        categoryFull: 'La categoría está llena (máx. 100)',
        savedTo: 'Guardado en Personal {bank}',
        movedTo: 'Movido a Personal {bank}',
        // "Se creó" / "Se eliminó" en vez de un participio: el nombre es texto
        // libre y "Bandeja creado" concuerda con nada.
        created: 'Se creó {name}',
        drillDeleted: 'Ejercicio eliminado',
        renamed: 'Renombrado',
        testBallFired: 'Pelota de prueba enviada',
        testFailed: 'Falló la prueba',
        noActiveBalls: 'No hay pelotas activas',
        noActiveBallsToPlay: 'no hay pelotas activas para jugar',
        testingDrill: 'Probando el ejercicio…',
        shareFailed: 'No se pudo compartir. Revisá la conexión.',
        givePresetName: 'Ponele un nombre al preset',
        presetSaved: 'Preset «{name}» guardado',
        presetDeleted: 'Se eliminó «{name}»',
        presetsExported: 'Presets exportados',
        presetsImported: '{added} nuevos importados, {updated} actualizados',
        nothingNewToImport: 'No hay nada nuevo que importar',
        noPresetsInFile: 'No se encontraron presets en el archivo',
        importFailed: 'La importación falló',
        aiSaved: 'Guardado en la pestaña IA',
        aiCleared: 'Ejercicios de IA eliminados',
        aiMoved: 'Movido a Personal {bank}',
        presetsReset: 'Presets restablecidos a los originales',
        maxPerAxis: 'Máx. 6 por eje',
        sessionDeleted: 'Sesión eliminada',
        sessionNotFound: 'Sesión no encontrada',
        historyDeleted: 'Historial eliminado',
        savedAsDefault: 'Guardado como predeterminado',
        restored: 'Restaurado',
        statsReset: 'Estadísticas restablecidas',
        goalReached: 'Meta alcanzada: {n} min',
        remoteDetected: 'Control detectado',
        drillsImported: 'Importado correctamente',
        drillsImportFailed: 'La importación falló',
        invalidCode: 'Código no válido (debe tener 6 caracteres)',
        searching: 'Buscando…',
        codeNotFound: 'Código no encontrado',
        importedTo: 'Importado en Personal {bank}',
        downloadError: 'Error de descarga'
    },

    // --- prompt() captions ---
    prompt: {
        newDrillName: 'Escribí el nombre del ejercicio nuevo:',
        renameDrill: 'Renombrar ejercicio:',
        shareCopy: '¡Ejercicio compartido! Copiá este código:'
    },

    // --- confirm() messages ---
    confirm: {
        deleteDrill: '¿Eliminar este ejercicio?',
        // La × se llevaba todos los cambios sin avisar.
        discardChanges: '¿Descartar los cambios de este ejercicio?',
        deletePreset: '¿Eliminar el preset «{name}»?',
        resetPresets: '¿Sustituir la biblioteca de presets por los originales? Los presets ya usados en ejercicios no se ven afectados.',
        saveAsDefault: '¿Guardar los ejercicios actuales como tu predeterminado?',
        restoreSaved: '¿Restaurar los predeterminados guardados?',
        restoreFactory: '¿Restaurar los ajustes de fábrica?',
        factoryReset: 'AVISO: ¿Eliminar TODOS los datos guardados y volver al estado original de fábrica?',
        resetStats: '¿Restablecer las estadísticas? Esto borra los contadores y todo el historial de entrenamiento.',
        deleteSession: '¿Eliminar esta sesión de entrenamiento? No se puede deshacer.',
        deleteAllSessions: '¿Eliminar todo el historial de entrenamiento? Esto no se puede deshacer.'
    },

    // --- alert() after a successful share ---
    alert: {
        shareSuccess: '¡Ejercicio compartido!\n\nCódigo: {code}\n\n(Copiado al portapapeles)'
    },

    // --- index.html: aria-labels and tooltips that are not visible text ---
    a11y: {
        backToDrills: 'Volver a los ejercicios',
        backToSettings: 'Volver a los ajustes',
        // El menú hamburguesa no tenía nombre accesible.
        mainMenu: 'Menú principal',
        deleteDrill: 'Eliminar',
        deletePreset: 'Eliminar preset',
        deleteSessionFrom: 'Eliminar la sesión del {when}',
        deleteSessionTitle: 'Eliminar esta sesión',
        createNewDrill: 'Crear un ejercicio nuevo',
        dragToReorder: 'Arrastrá para reordenar',
        swapBalls: 'Intercambiar estas dos pelotas',
        playDrill: 'Iniciar ejercicio',
        editDrill: 'Editar ejercicio',
        installApp: 'Instalar Nova',
        // Los tres nombres tienen que ser paralelos: "el más fácil" no
        // concuerda con nada y mezclaba dos ejes (nivel y velocidad) en uno.
        star1: 'Una estrella: el nivel más fácil',
        star2: 'Dos estrellas: un poco más de velocidad y efecto',
        star3: 'Tres estrellas: el nivel más rápido y con más efecto',
        openAi: 'Abrir el asistente IA',
        talk: 'Hablarle al asistente',
        send: 'Enviar lo que escribiste',
        // El botón de parar cubre la respuesta hablada, el turno del modelo en
        // curso y una grabación abierta, así que dice las tres cosas.
        stop: 'Detener al asistente',
        // El par − / + de cada campo no tiene texto visible: su nombre tiene
        // que decir qué cambia.
        decrease: 'Bajar {name}',
        increase: 'Subir {name}',
        // El título del editor es un botón: su nombre tiene que decir qué hace
        // al tocarlo y conservar el nombre visible, que es lo que dice el
        // control por voz.
        renameDrillName: 'Renombrar {name}',
        // Las filas de un eje no tienen etiqueta visible propia, solo el título
        // del eje arriba.
        axisLabel: '{axis} {n}: nombre',
        axisValue: '{axis} {n}: valor'
    },

    placeholder: {
        myNewDrill: 'Mi nuevo ejercicio',
        presetName: 'Nombre del preset',
        label: 'Etiqueta',
        shareCode: 'ABC123'
    }
};
