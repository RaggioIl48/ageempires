# Auditoría visual de las siete civilizaciones

Rama `feature/civilization-visuals` (desde `bffca13`). Alcance: **solo arte y asignaciones**. No cambian
estadísticas, balance, reglas de combate, Canvas 2D, red ni servidor.

## Cómo leer esta auditoría

| Marca | Significado |
|---|---|
| ✅ | Adecuado: representa a ese pueblo y su época. |
| 🟡 | Sustituto: recurso de otra cultura o genérico, aceptable por ahora. |
| ❌ | Erróneo o anacrónico: se nota y conviene reemplazarlo. |

Prioridad de reemplazo: **P1** se ve en cada partida y confunde · **P2** sustituto notable · **P3** detalle.

Épocas del juego: 1 Tribal · 2 Media · 3 Industrial · 4 Moderna.

## Resumen

**Corregido en esta rama** (con recursos que ya estaban en el proyecto o en la caché de 0 A.D.):

| Problema | Antes | Ahora |
|---|---|---|
| Romanos en la Edad Tribal | Centro Urbano y ciudad de entramado medieval (Unknown Horizons) | Ciudad romana de 0 A.D. |
| Casas germanas y vikingas | Casas redondas britanas y celtas | Casa rectangular de madera (modelo galo) |
| Infantería, jinetes y trabajadora vikingos | Modelos atenienses y espartanos | Cuerpos del norte de Europa, escudo redondo, casco cónico |
| Huscarl | Lanza | Hacha, sin escudo |
| Chosen Axeman | Espada | Hacha |
| Axe Thrower | Jabalinas | Hacha en la mano, sin jabalinas de repuesto |
| Ulfhednar | Sin piel de lobo | Piel de lobo |
| Guerrero romano (Tribal) | Modelo `servus` (esclavo) | Soldado romano sin casco ni escudo, con hacha |

**Dos costos de estas correcciones**, para decidir con conocimiento:

1. En esta entrega de Claude, la ciudad romana comparte arquitectura entre épocas. La integración T1
   conserva el Centro Urbano romano de 0 A.D. en la Edad Tribal y activa Forum & Curia Romana en la
   Edad Media. El foro sigue en las épocas 3 y 4 como edificio cívico de la misma ciudad. Los demás
   edificios conservan sus asignaciones y los conjuntos específicos para las épocas tardías siguen pendientes.
2. Germanos y vikingos usan **la misma casa que los galos**. El color del jugador sigue distinguiendo
   bandos; las casas largas propias quedan pendientes.

## Comparaciones visuales

Ciudad romana en la Edad Tribal (arriba antes, abajo ahora):

![Romanos Tribal antes y después](img/civ-audit/romans-tribal-before-after.png)

Casas de germanos, vikingos y galos (referencia), antes y ahora:

![Casas antes y después](img/civ-audit/houses-before-after.png)

Guerrero romano, lanzador de hachas, Chosen Axeman, Huscarl y Ulfhednar:

![Unidades con hacha antes y después](img/civ-audit/axes-and-romans-before-after.png)

Infantería y trabajadora vikingas:

![Vikingos a pie antes y después](img/civ-audit/vikings-foot-before-after.png)

Caballería vikinga:

![Vikingos a caballo antes y después](img/civ-audit/vikings-riders-before-after.png)

Vista general tras los cambios (filas: romanos, mongoles, galos, germanos, visigodos, ostrogodos,
vikingos; columnas: centro urbano, casa, almacén, cuartel, arquería, establo, tecnología, mercado,
monasterio, torre, fortaleza; recuadro gris = dibujado con formas):
[Tribal](img/civ-audit/overview-era1.png) · [Media](img/civ-audit/overview-era2.png) ·
[Industrial](img/civ-audit/overview-era3.png) · [Moderna](img/civ-audit/overview-era4.png).

## Recursos y licencias

| Paquete | Uso | Licencia | Créditos en `credits.json` | Estado |
|---|---|---|---|---|
| 0 A.D. (Wildfire Games), commit `61a3b950` | Soldados, ciudades, torres, murallas, fortalezas | CC-BY-SA 3.0 | `0ad:units`, `0ad:structures` | ✅ Compatible. Las hojas de soldados se publican como CC-BY-SA 4.0 |
| Unknown Horizons | Edificios genéricos por estilo | CC-BY-SA 3.0 | `uh:graphics`, `uh:barracks-props` | ✅ Compatible |
| LPC (varios paquetes) | Unidades y máquinas 2D | OGA-BY, CC-BY, CC-BY-SA, GPL, CC0 según archivo | una entrada por archivo | ✅ Compatible (ADR-001) |
| Modelos sueltos | Máquinas | CC0 | `model` | ✅ |

Esta rama **no agrega paquetes ni descarga archivos**: todo salió de recursos ya incorporados, por lo
que `credits.json` no cambia. Las licencias admitidas están en `tools/art/licenses.mjs` (sin NC ni ND) y
las comprueba `server/test/art.test.ts`. Al ser CC-BY-SA, cualquier paquete derivado debe conservar la
atribución y la misma licencia.

## Matriz de edificios

Cubre centro urbano, casa, almacén, cuartel, arquería, establo, tecnología y mercado. "UH" = Unknown
Horizons (genérico europeo).

| Pueblo | 1 Tribal | 2 Media | 3 Industrial | 4 Moderna |
|---|---|---|---|---|
| Romanos | ✅ 0 A.D. romano | ✅ 0 A.D. romano | ❌ P2 romano clásico | ❌ P2 romano clásico |
| Mongoles | ✅ campamento de gers propio (art-pilots/mongol-architecture) | ✅ ordu imperial: gers blancas con azul, terrazas y empalizadas | ✅ ordu imperial | ✅ ordu imperial |
| Galos | ✅ 0 A.D. galo y celta | ✅ galo y celta | 🟡 P3 UH entramado | ❌ P3 UH piedra |
| Germanos | 🟡 P1 britano (centro y edificios militares redondos); casa rectangular gala | igual que Tribal | 🟡 P3 UH entramado | ❌ P3 UH piedra |
| Visigodos | ❌ P1 UH cabañas, cuartel de entramado | 🟡 0 A.D. íbero; ❌ P1 centro urbano UH | igual que Media | ❌ P3 UH piedra |
| Ostrogodos | ❌ P2 UH cabañas, cuartel de entramado | 🟡 P2 heleno y romano (templos y columnas) | igual que Media | ❌ P3 UH piedra |
| Vikingos | 🟡 P2 celta y britano (salón rectangular; arquería y establo redondos); casa rectangular gala | igual que Tribal | 🟡 P3 UH entramado | ❌ P3 UH piedra |

Edificios que no siguen la tabla:

| Edificio | Recurso | Valoración |
|---|---|---|
| Torre, fortaleza, muralla y puerta | 0 A.D. por pueblo: romano, galo, britano (germanos), galo (vikingos), íbero (visigodos), heleno (ostrogodos); los mongoles usan su propio campamento empalizado (torre y fortaleza), pero murallas y puertas siguen siendo Han | ✅ romanos y galos · 🟡 P2 resto. La fortaleza germana usa el modelo britano, con una torre redonda de tipo broch, propia de Escocia |
| Monasterio | Un templo de 0 A.D. por pueblo, en todas las épocas | ❌ P2: visigodos y ostrogodos (cristianos) muestran templos de columnas paganos · 🟡 P3 galos, germanos y vikingos casi idénticos entre sí y al centro de tecnología |
| Edificios únicos y maravilla | Dibujados con formas | 🟡 P2 necesitan sprites propios |
| Granjas, canteras, minas, fábricas | Comunes a todos | 🟡 P3 |

## Matriz de unidades

Actor = modelo de 0 A.D. del que se dibuja la unidad (`tools/art/soldiers.mjs`).

| Pueblo | Infantería y tiradores | Caballería y general | Monje y trabajador | Valoración |
|---|---|---|---|---|
| Romanos | `romans/*`: guerrero, lancero, espadachín, legionario, triario; arquero = jabalinero con arco | `romans/cavalry_*`; general (Legate) | `romans/healer`, `female_citizen` | ✅ (arquero 🟡 P3) |
| Mongoles | `han/*` (guerrero, espadachín), `persians/*` (lancero, arquero) | `han/cavalry_*` y `persians/` (explorador); keshig, arquero a caballo, general (Khan) | `han/healer`, `persians/female_citizen` | 🟡 P1: ni deel ni laminar mongol |
| Galos | `gauls/*`: guerrero, lancero, espadachín, elegido, fanático, hondero con arco | `gauls/cavalry_*`; general (Chieftain); carro de guerra | `celts/healer`, `female_citizen` | ✅ |
| Germanos | `britons/*` y un `gauls/` (espadachín); hacheros con hacha | `britons/cavalry_*` con cascos distintos; general (Warlord) | `celts/healer`, `female_citizen` | 🟡 P2: britanos como proxy |
| Visigodos | `iberians/*`; arquero acorazado = `carthaginians/infantry_archer_e` | `iberians/cavalry_*`; general (Dux) | `romans/healer`, `iberians/female_citizen` | 🟡 P2: equipo prerromano, siglos antes del reino visigodo |
| Ostrogodos | `seleucids/*`; banda guerrera = tracio | `seleucids/cavalry_*`; lancero gótico; general (Comes) | `romans/healer`, `seleucids/female_citizen` | 🟡 P2: equipo helenístico, no del siglo VI |
| Vikingos | `gauls/*` con escudo redondo, casco cónico y hachas; ulfhednar = `iberians/` con piel de lobo | `gauls/cavalry_*` con escudo redondo y casco cónico; general (Jarl) | `celts/healer`, `celts/female_citizen` | 🟡 P2: mejor que antes, sin modelos nórdicos |

Comunes a todos: fusilero, antitanque e infantería mecanizada (cuerpos de 0 A.D. con armas construidas a
mano), húsares (jinete de 0 A.D.) y las máquinas de asedio, tanque, avión y artillería. Son 🟡 P3:
genéricos por diseño.

Detalles pendientes que se ven en partida:

- **Axe Thrower:** el proyectil se dibuja como una flecha. Corregirlo exige tocar el render (Canvas), fuera
  del alcance de esta tarea. P2.
- **Huscarl:** lleva un hacha de una mano; la descripción del juego dice "great axe". No hay hacha danesa
  en la caché (la `kush_axe_twohanded` se lee como lanza y se descartó). P2.
- **Cascos vikingos:** el casco cónico es persa y se ve de bronce; debería ser de hierro. P2.

## Dirección artística por facción

Reglas comunes: vista isométrica 2:1 con la misma luz que los modelos de 0 A.D.; figura de unos 34 px en
el mundo; el color del jugador en una superficie grande (túnica, capa o escudo); cada pueblo se reconoce
por **silueta antes que por textura**: forma del techo en edificios; casco, escudo y arma en soldados.

| Pueblo | Edificios (silueta, material) | Soldados y general | Clave de lectura en batalla |
|---|---|---|---|
| Romanos | Tejas rojas, muros claros, planta ortogonal. Tribal: madera y adobe con terracota; Media: piedra y columnas | Casco con carrillera, escudo grande rectangular u oval, gladius y pilum; Legate con capa y penacho | Muro de escudos rectangulares |
| Mongoles | Gers de fieltro, redondas y bajas: campamento en la Edad Tribal, ordu imperial (fieltro blanco y azul, terrazas, empalizadas) desde la Edad Media | Deel largo, armadura laminar, casco con cubrenuca, arco compuesto; Khan con piel y estandarte | Casi todo a caballo, arcos |
| Galos | Madera y techo de paja alto, empalizadas | Pantalones a cuadros, escudo hexagonal u oval largo, espada larga; Chieftain con casco decorado | Escudos largos y torques |
| Germanos | Casa larga rectangular de madera, techo de paja a dos aguas, sin piedra | Túnica oscura, escudo oval o redondo con umbo, framea y hacha; Warlord con piel | Colores apagados, hachas |
| Visigodos | Piedra sencilla, tejas, arcos de herradura (Hispania) | Cota de malla, spangenhelm, spatha, escudo redondo; Dux a caballo | Jinetes pesados con casco segmentado |
| Ostrogodos | Italia tardorromana: ladrillo, tejas, arquerías | Spangenhelm decorado, laminar o malla, lanza larga de caballería; Comes con capa | Lanceros montados |
| Vikingos | Casa larga de lados curvos, madera y tepe | Casco de hierro cónico, escudo redondo grande pintado, hacha larga; Jarl con piel | Escudos redondos y hachas |

## Mejoras posibles

### Implementadas ahora

Las de la tabla del [resumen](#resumen).

### Posibles con recursos existentes, pero que requieren permiso o cambios fuera de esta tarea

| Mejora | Qué falta | Prioridad |
|---|---|---|
| Proyectil de hacha | Cambio en el render | P2 |

Se descartó dar a los germanos los edificios galos: quedarían idénticos a los galos y se perdería la
lectura entre pueblos.

Se descartó también usar el centro cívico íbero de 0 A.D. como centro urbano visigodo: no se descarga.
El pueblo necesita un edificio con identidad histórica propia (ver
[recurso pendiente](#recurso-pendiente-centro-urbano-visigodo)).

### Requieren modelos o sprites nuevos

| Prioridad | Recurso | Épocas |
|---|---|---|
| P1 | Visigodos: centro urbano propio, siglos VI–VII (ver abajo) | 2–3 |
| ✅ | Mongoles: ger en todos los edificios, campamento y ordu imperial (art-pilots/mongol-architecture) | 1–4 |
| P1 | Mongoles: guerreros y jinetes con deel y laminar | 2 |
| P1 | Germanos: casa larga como centro urbano y edificios militares | 1–2 |
| P1 | Visigodos y ostrogodos: set Tribal propio | 1 |
| P2 | Romanos: set temprano y set de las épocas 3 y 4 | 1, 3, 4 |
| P2 | Godos: spangenhelm, spatha, escudo redondo; edificios del siglo VI–VII | 2–3 |
| P2 | Vikingos: casco de hierro, hacha danesa, arquería y establo rectangulares | 1–2 |
| P2 | Monasterios cristianos (basílica) para romanos tardíos, visigodos y ostrogodos | 1–4 |
| P2 | Edificios únicos y maravilla de cada pueblo | 2–4 |
| P3 | Ciudades de las épocas 3 y 4 para los pueblos que hoy comparten Unknown Horizons | 3–4 |

### Recurso pendiente: centro urbano visigodo

Previsto para una próxima entrega artística. Hoy el centro urbano visigodo es genérico (Unknown
Horizons) en todas las épocas.

- **Inspiración:** construcciones de los siglos VI–VII, en especial Recópolis (ciudad fundada por
  Leovigildo en 578) y la arquitectura hispanovisigoda (ver [referencias](#referencias-históricas)).
- **Propuesta de silueta:** conjunto palacial compacto de piedra, cubierta de tejas y arcos de herradura,
  que se distinga a simple vista del foro romano y del centro urbano ostrogodo.
- **Formato:** el mismo que se pide para los edificios del paquete romano: vista isométrica 2:1, máscara
  de color del jugador, `tiles: 3` y licencia admitida con créditos.
- **Alcance:** épocas 2 y 3, donde los visigodos ya tienen ciudad propia. El set Tribal figura aparte.

## Paquete visual romano (en desarrollo por Gemini)

Esta rama no toca ni integra esos archivos. Para integrarlos sin retrabajo, deberían cumplir:

- **Historia:** un set temprano de madera, adobe y terracota distinto del clásico de piedra; un centro
  urbano que se lea como foro; soldados con silueta distinta entre guerrero, astado, legionario y triario.
- **Edificios:** una vista isométrica 2:1, PNG con transparencia, máscara de color del jugador aparte, y
  los datos `w`, `h`, `tiles` (centro urbano, cuartel y similares: 3; casa y almacén: 2), `ax`, `ay`.
- **Soldados:** 8 direcciones en orden `oga8`; animaciones `idle`, `walk`, `run`, `attack`, `die` (y
  `charge` para jinetes), cuadro de impacto declarado y máscara de color en **todas** las animaciones.
- **Licencia:** CC0, CC-BY, OGA-BY, CC-BY-SA o GPL, con autoría y URL para `credits.json`. Sin NC ni ND.
- **Calidad:** no reemplazar un recurso actual por otro con menos detalle o menos legible.

## Referencias históricas

Consultadas a través de resúmenes de búsqueda; conviene revisar la fuente antes de citarlas en clase.

- Casas largas rectangulares (germanos y vikingos):
  [catálogo de la Universidad de Aarhus](https://openbooks.kb.dk/au/catalog/book/369),
  [Universidad de Oslo](https://www.uio.no/english/research/research-news/apollon/articles/2017/vikinghouse.html),
  [Museo de Silkeborg](https://museumsilkeborg.dk/living-conditions),
  [Smithsonian](https://www.smithsonianmag.com/smart-news/archaeologists-find-one-of-largest-viking-longhouses-in-scandinavia-180979177/).
- Armas y equipo vikingo:
  [Museo de Barcos Vikingos de Roskilde](https://www.vikingeskibsmuseet.dk/en/professions/education/knowledge-of-sailing/the-ships-crew/crewmembers-in-the-viking-age/weapons-and-equipment).
- Ulfhednar (la iconografía es interpretativa y los textos son muy posteriores):
  [Universidad de Bergen](https://arcnames.w.uib.no/2021/01/26/wolves-of-war/),
  [casco de Vendel](https://scalar.usc.edu/works/the-viking-world/helmet-from-grave-i-at-vendel-sweden).
- Hacha arrojadiza (documentada sobre todo entre los francos):
  [History of War](https://www.historyofwar.org/articles/weapons_francisca.html),
  [Aspects of History](https://aspectsofhistory.com/the-francisca/).
- Arquitectura romana temprana con terracota:
  [British School at Rome](https://bsr.ac.uk/stories-from-falerii-novi-2-traces-of-the-sacred-architectural-terracottas-from-falerii-novi/),
  [Palomar College](https://pressbooks.palomar.edu/arthc1100/chapter/the-mysterious-etruscans-and-the-roman-republic/).
- Esclavos y legión (solo los libres servían; los *volones* fueron una excepción de emergencia):
  [comentario a Livio, Dickinson College](https://dcc.dickinson.edu/node/29377),
  [Smith's Dictionary, *Volones*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/Volones.html).
- Spangenhelm:
  [Metropolitan Museum](https://www.metmuseum.org/art/collection/search/35692),
  [Kunsthistorisches Museum](https://www.khm.at/en/artworks/sechsteiliger-spangenhelm-372279).
- Arquitectura visigoda:
  [Archaeology Magazine, Recópolis](https://www.archaeology.org/issues/march-april-2021/features/the-visigoths-imperial-ambitions/),
  [Parque Arqueológico de Recópolis](https://artsandculture.google.com/story/YQVxYe4NfwlhIQ).
- Mongoles: [ger, UNESCO](https://ich.unesco.org/en/RL/traditional-craftsmanship-of-the-mongol-ger-and-its-associated-customs-00872),
  [equipo guerrero, City University of Hong Kong](https://www.cityu.edu.hk/en/bg/exhibitions/hunters-warriors-spirits/warriors).

## Verificación y herramientas

- `server/test/civ-art.test.ts` y `server/test/civ-soldiers.test.ts`: fijan las correcciones.
- `node tools/art/contact.mjs <época 1-4> salida.png`: hoja de contacto de los edificios que muestra el juego.
- `node tools/art/contact.mjs units salida.png client/public/art/units.json "id,id;id,id"`: reposo y ataque.
- Ciudades: `node tools/art/forts.mjs city <pueblo>`. Soldados: `node tools/art/soldiers.mjs <id>`, luego
  `node tools/art/trim.mjs <id>` y `node tools/art/stride.mjs <id>`.
