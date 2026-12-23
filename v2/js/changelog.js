/**
 * What changed, in the player's words. The ONE place it is written.
 *
 * The "What's new" screen renders it, the version number the app shows is the
 * first entry's, and `tools/changelog.mjs` turns it into CHANGELOG.md and the
 * GitHub release notes. AGENTS.md, "Releasing", has the rules.
 *
 * Newest first. Plain text, no markup, and `en` and `es` say the same things in
 * the same order. This module imports nothing: the dictionaries read
 * APP_VERSION from it, and the tool loads it under bare Node.
 */
export const CHANGELOG = [
    {
        version: '2.7',
        date: '2026-12-23',
        en: [
            'No more gap between rounds: with the pause at 0, the robot keeps the rhythm from one round to the next.',
            'Pause really pauses: Resume carries on from the same ball, and the ball count is what the robot actually threw.',
            'Drills with more than 9 balls play in full, with a very short break along the way.',
            'Recently played: tap the clock next to the ★ to see your last 20 drills.',
            'Settings → Training: choose the countdown (0 to 5 seconds), set a goal in minutes for each session, or pause and stop with a Bluetooth remote.',
            'Statistics shows how long you really trained, not only how long you were connected.',
            'On iPhone, try the app in the Bluefy browser. Tell us how it goes.'
        ],
        es: [
            'Sin cortes entre rondas: con la pausa en 0, el robot mantiene el ritmo de una ronda a la siguiente.',
            'La pausa ahora pausa de verdad: Seguir continúa desde la misma pelota, y se cuentan las pelotas que el robot realmente tiró.',
            'Los ejercicios de más de 9 pelotas se juegan completos, con una pausa muy corta en el medio.',
            'Jugados recién: tocá el reloj al lado de la ★ para ver tus últimos 20 ejercicios.',
            'Ajustes → Entrenamiento: elegí la cuenta regresiva (de 0 a 5 segundos), poné una meta de minutos por sesión, o pausá y pará con un control remoto Bluetooth.',
            'Las estadísticas muestran cuánto entrenaste de verdad, no solo cuánto estuviste conectado.',
            'En iPhone, probá la app en el navegador Bluefy. Contanos cómo te va.'
        ]
    },
    {
        version: '2.6',
        date: '2026-12-23',
        en: [
            'Reordering drills works on phones again: rest a finger on the dots at the right of a drill, then drag.',
            'Tapping anywhere on a drill starts it, not just the play button. To edit, tap the bigger pencil or press and hold. Prefer the old way? Settings → Drills.',
            'Drag a custom drill onto another Custom tab to move it there, with a finger too.',
            'The play button is bigger, and long drill names are shown in full.',
            'A favourite keeps its star when you move it to another set.',
            'This list: what changed in each version, from the menu → About.'
        ],
        es: [
            'Volvió el reordenar en el celular: apoyá el dedo en los puntos a la derecha de un ejercicio y arrastrá.',
            'Tocar cualquier parte de un ejercicio lo inicia, no solo el botón. Para editarlo, tocá el lápiz, ahora más grande, o mantenelo apretado. ¿Preferís como antes? Ajustes → Ejercicios.',
            'Arrastrá un ejercicio personal hasta otra pestaña Personal para moverlo ahí, también con el dedo.',
            'El botón de iniciar es más grande y los nombres largos se ven completos.',
            'Un favorito conserva su estrella cuando lo movés a otro grupo.',
            'Esta lista: qué cambió en cada versión, desde el menú → Acerca de.'
        ]
    },

    // Before 2.6 the number was not raised on each release, so these have only
    // a date. Every new entry needs a version.
    {
        date: '2026-11-23',
        en: [
            'Sets with a rest between them.',
            'A run screen you can read from two metres away, with sound and vibration cues and a button to repeat the drill.',
            'Left-handed mirror, and a calibration for your table.',
            'Favourites: star a drill and filter the list by ★.',
            'Play connects the robot if it needs to, and a robot you already used reconnects without the picker.',
            'The robot position grid uses the same numbers as the manufacturer\'s app.'
        ],
        es: [
            'Series con descanso entre ellas.',
            'Una pantalla de juego que se lee a dos metros, con avisos de sonido y vibración y un botón para repetir el ejercicio.',
            'Modo zurdo (espejo) y calibración para tu mesa.',
            'Favoritos: marcá un ejercicio con la estrella y filtrá la lista con ★.',
            'Iniciar conecta el robot si hace falta, y un robot que ya usaste se reconecta sin elegirlo de nuevo.',
            'La grilla de posición del robot usa los mismos números que la app del fabricante.'
        ]
    },
    {
        date: '2026-11-08',
        en: [
            'Tell the app where the robot stands and it adjusts every ball.',
            'Difficulty is shown as one, two or three stars, for your own drills too.',
            'A more compact main screen. Tapping a drill opens the editor and the play button starts it.'
        ],
        es: [
            'Decile a la app dónde está el robot y ajusta cada pelota.',
            'La dificultad se muestra con una, dos o tres estrellas, también en tus ejercicios.',
            'Pantalla principal más compacta. Tocar un ejercicio abre el editor y el botón de iniciar lo inicia.'
        ]
    },
    {
        date: '2026-10-03',
        en: [
            'The assistant can use your own voice model to understand speech.',
            'You can stop the assistant while it is talking, and its answers are shorter.',
            'Serves built by the assistant bounce on the robot\'s side first, like a real serve.'
        ],
        es: [
            'El asistente puede usar tu propio modelo de voz para entender lo que decís.',
            'Podés parar al asistente mientras habla, y sus respuestas son más cortas.',
            'Los saques que arma el asistente pican primero del lado del robot, como un saque real.'
        ]
    },
    {
        date: '2026-09-29',
        en: [
            'An AI assistant that builds a drill from what you say or type. Common commands work with no key and no signal.',
            'An optional account to back up your drills.',
            'A new look, and drill names can use any character.'
        ],
        es: [
            'Un asistente de IA que arma un ejercicio con lo que decís o escribís. Los pedidos comunes funcionan sin clave y sin señal.',
            'Una cuenta opcional para respaldar tus ejercicios.',
            'Nuevo diseño, y los nombres de los ejercicios aceptan cualquier carácter.'
        ]
    },
    {
        date: '2026-09-28',
        en: [
            'Ball presets: ready-made balls to drop into any drill.',
            'Statistics with your training history.',
            'Install the app and use it with no internet connection.',
            'English and Spanish.'
        ],
        es: [
            'Presets de pelota: pelotas listas para sumar a cualquier ejercicio.',
            'Estadísticas con tu historial de entrenamiento.',
            'Instalá la app y usala sin conexión a internet.',
            'Inglés y español.'
        ]
    }
];

/** The number shown in the footer, the About box and Settings. */
export const APP_VERSION = CHANGELOG[0].version;
