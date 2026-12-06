# Guía del administrador de Nexo Router

**Proyecto 4 · Versión 4.1**

Nexo sirve una interfaz y una API HTTP mediante un Worker. En Sites se ejecuta directamente. En local y en Cloud Run se usa un adaptador Node. El clasificador semántico calibrado es el inicial del laboratorio y de `/api/ask`. Seleccione explícitamente `semantic`, `hybrid` o `rules` si necesita comparar con otro clasificador.

## Arranque y comprobación del router de tres niveles

Desde el directorio fuente, con Node 22 o posterior:

```sh
node scripts/build.mjs
node --test tests/*.test.mjs
node server/node.mjs
```

Abra `http://127.0.0.1:8080/#laboratorio/seleccion` o use **Entregables → Probar la selección de modelo** en el sitio. Compruebe **Definir DNS** (económico), **Redactar un aviso** (estándar) y **Comparar enlaces** (premium). La vista muestra el nivel, la complejidad y sus motivos. **Seleccionar nivel de modelo** vuelve a clasificar un texto editado. Esta prueba de selección funciona sin proveedor y sin descarga de pesos. [Vista publicada](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio/seleccion)

En **Ver generaciones reales y costos**, la tabla **FinOps V4 · router adaptativo frente a premium fijo** reúne los cinco KPIs. Verifique acierto de routing (11/12 frente a 4/12), ahorro estimado (8,02 %), latencia por tipo (simple, generación y razonamiento), throughput (0,446 y 0,313 respuestas/s) y costo proyectado por mil (USD 0,581604 y 0,632333). Abra **Leer un par de respuestas reales de Ollama** y contraste UUID, nivel, modelo, salida y tokens en el registro descargable. El origen de estos KPI son 24 generaciones secuenciales en CPU local con Ollama y tarifas de escenario de Vertex. [Tabla de experimentos](https://nexo-router-lab.renzo-1234.chatgpt.site/#experimentos) · [Registro por consulta](evidencia/finops-premium-v4.json)

En otra terminal, verifique el contrato HTTP de selección sin incurrir en costo de inferencia. Esta consulta de demostración usa el clasificador calibrado y la estrategia adaptativa:

```sh
curl -sS http://127.0.0.1:8080/api/status
curl -sS http://127.0.0.1:8080/api/route \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Redacta un aviso de mantenimiento en dos frases para los clientes.","mode":"demo","classifier":"balanced","strategy":"adaptive"}'
```

Revise `tier`, `queryType`, `score` y `mode`. Como control secundario de cero inferencia, `POST /api/ask` con `{"prompt":"7 más 4"}` debe devolver `method: arithmetic`, `calculation.result: "11"` y cero llamadas al proveedor. En resolución automática, un cliente de API sin motor puede recibir `409 DEVICE_REQUIRED`. En soporte exclusivo, `422 OUTSIDE_SUPPORT` indica que el texto queda fuera de las herramientas. `/api/route` conserva el modo demo predeterminado para clientes anteriores. [Arquitectura](arquitectura.md) · [Validación de aritmética](validacion-aritmetica-v4.md)

## Configurar generación

| Destino | Requisitos de ejecución |
| --- | --- |
| Navegador | CPU con WebAssembly SIMD o GPU con WebGPU y `shader-f16`. Se solicita consentimiento para descargar un modelo. El texto se procesa en el dispositivo. Revise memoria y límites de contexto. |
| Ollama en Node | Active `ROUTER_OLLAMA_ENABLED=1` y prepare los tres modelos del catálogo en el daemon de loopback. Los ensayos usaron SmolLM2 135M, Qwen2.5 0.5B y Qwen2.5 1.5B con variables de modelo explícitas. |
| Vertex AI en Cloud Run | Configure `VERTEX_PROJECT_ID`, `VERTEX_LOCATION` y `ROUTER_LIVE_CATALOG`. El servicio usa su identidad de ejecución. Los tres IDs y las tarifas deben coincidir con el producto, mercado y rango de contexto autorizados. |
| Gemini Developer API en Sites | Configure `GEMINI_API_KEY` como secreto del servidor y suministre un catálogo compatible en `ROUTER_LIVE_CATALOG`. El estado de configuración puede consultarse con `/api/status`. |

Para una solicitud adaptativa al proveedor, el clasificador fija la capacidad mínima. Luego se cotizan los candidatos aptos con el tamaño estimado de entrada y el máximo de salida, se selecciona el de menor costo previsto y se verifica el tope con el conteo real de entrada. La respuesta identifica el mínimo, los candidatos y el nivel elegido en `costDecision`. Una estrategia fija conserva el nivel impuesto. [Implementación del selector](../server/api.mjs)

El catálogo define tres propiedades `economy`, `standard`, `premium` con ID distinto y tarifas `inputRate`, `outputRate` y, opcionalmente, `cachedInputRate` en USD por millón. El router admite hasta 12 000 caracteres de entrada, 30 s para el proveedor y USD 0,05 estimados por solicitud. En el catálogo de aceptación ajusta el máximo de salida a 384, 768 o 1 024 tokens según la tarea y selecciona el nivel de razonamiento compatible. Los tiempos de inferencia gestionada dependen de la cuenta, ubicación y revisión. [Catálogo global](../infra/catalogo-vertex-global.json) · [Proveedor local](ollama.md) · [CPU](inferencia-cpu.md) · [GPU](inferencia-navegador.md)

## Operar la evaluación por lotes

**Evaluar mi lote** permite clasificar en el navegador sin proveedor. El CSV UTF-8 admite separador de coma o punto y coma, cabecera, comillas dobles y campos multilínea correctamente entrecomillados. El límite efectivo de entrada es 2 MiB. El ID debe ser único, de 1 a 64 caracteres; la consulta admite hasta 12 000 y la referencia hasta 4 000. `nivel` acepta las tres etiquetas económicas, intermedias y premium o sus claves `economy`, `standard`, `premium`. Clasificación admite 100 filas. Para medir inferencia se admiten de 1 a 12 y se planifican dos despachos por fila. [Interfaz de lotes](https://nexo-router-lab.renzo-1234.chatgpt.site/#lotes)

El plan comprueba `GET /api/status` y los modelos disponibles del motor elegido. Una generación usa `POST /api/route` con clasificador `balanced`, caché deshabilitada y estrategia adaptativa o premium fija. Cada despacho debe identificarse por ID de caso, estrategia, modelo y UUID. Con proveedor en vivo, el presupuesto se divide entre las solicitudes previstas y el límite por llamada se redondea hacia abajo en microdólares. Por ejemplo, para tres casos hay seis llamadas: un presupuesto de USD 0,06 equivale a un máximo de USD 0,01 por llamada. El backend comprueba `maxRequestUsd` y mantiene su propio techo de USD 0,05. Una solicitud cuyo máximo exceda el límite se rechaza antes de generar. En un error o cancelación después del despacho, preserve la reserva correspondiente hasta conciliar el uso con el proveedor.

| Origen | Datos que se pueden auditar | Alcance financiero |
| --- | --- | --- |
| Clasificación local | Nivel recomendado, etiqueta si existe y acierto sobre filas etiquetadas. | Cero llamadas a modelos. El rendimiento de inferencia y los costos por tokens quedan sin medir. |
| Ejecución Ollama | Respuestas reales, modelo, UUID, tokens y latencia recibidos en la instalación local. | Los tokens pueden valorizarse al catálogo Gemini como escenario. La energía y el hardware quedan sin medición. |
| Ejecución gestionada | Respuestas del proveedor, uso y estimación según el catálogo configurado. | La factura final se concilia en la cuenta. Un despacho sin respuesta confirmada puede tener consumo pendiente. |
| Informe JSON importado | Resultados y cobertura recuperados de un archivo aportado, comprobados por el lector. | Se conserva la base de costo declarada. Leer o exportar de nuevo el archivo no ejecuta inferencia. |

Para un lote interrumpido conserve el JSON original. Revise cuántas respuestas se obtuvieron, los errores por despacho, los pares con datos comparables, los casos etiquetados y los casos con referencia y respuesta. Un resultado de ahorro con cobertura parcial se refiere solo a ese subconjunto. Los valores desconocidos conservan ese estado. El importador admite informes de generación de hasta 8 MiB y recalcula el resumen. Para comprobar la instalación, abra el ejemplo incluido: debe leer seis despachos, seis UUID y tres pares comparables. [Recibos reales de Ollama](evidencia/lote-usuario-v41.json) · [Guía de usuario](guia-usuario.md)

Para repetir el ejemplo con generación, ejecute Nexo en loopback y habilite Ollama con los tres modelos de la evidencia. Con Nexo escuchando en el puerto 18614, el siguiente comando produce otro informe en un archivo nuevo y hace seis llamadas al modelo. El texto y los tiempos pueden variar en otra corrida. [Comprobación reproducible](../scripts/check-user-batch.mjs)

```sh
node scripts/check-user-batch.mjs --run mi-lote-ollama.json 18614
```

## Caché privada y observabilidad

Para activar la reutilización, envíe `cache: true` y `x-nexo-cache-scope` con un UUID v4 aleatorio por sesión. La clave cubre identidad, modo, modelo, configuración y consulta exacta. El daemon Ollama debe informar el digest instalado. La caché es por instancia, dura hasta 300 s y admite hasta 128 respuestas. Las respuestas parciales, erróneas o de más de 20 000 caracteres se excluyen. Dos solicitudes concurrentes anteriores al guardado pueden ejecutar dos inferencias.

En los modos explícitos de modelo, la salida se coteja cuando la entrada es aritmética reconocida. `validation.status` identifica `confirmed`, `incorrect` o `unverified`. Una salida no confirmada omite el guardado y registra `cacheStatus: bypass` cuando hay una clave válida. En un acierto, los tokens nuevos y `providerCalls` valen cero; `originalUsage` conserva la ejecución inicial. Los indicadores de costo del router son estimaciones o valores desconocidos y `billedUsd` queda sin conciliar. [Evidencia histórica del problema](evidencia/cache-v3.json) · [Controles FinOps](finops-ejecucion-v3.md)

La comprobación con Qwen2.5 0.5B incluyó 17 generaciones y 11 reutilizaciones en 28 solicitudes explícitas. Las seis salidas numéricas incorrectas quedaron fuera de la caché. Para revisar la secuencia, compare `validation`, `cacheStatus` y `providerCalls` por UUID. [Registro HTTP de caché V4](evidencia/cache-v4.json)

En **Observabilidad** se conservan hasta 200 eventos técnicos de la sesión. Se correlacionan por UUID y se distingue latencia, modelo, errores, tokens y etiquetas de routing evaluables. Para leer un archivo de eventos use `node scripts/observabilidad.mjs nexo-eventos-sesion.jsonl`. La exportación de sesión omite prompts y respuestas. Para GCP se requiere el registro estructurado del backend y las métricas de la revisión desplegada. [Indicadores y consultas](observabilidad.md)

## Un solo comando para el ensayo GCP

Abra Cloud Shell con un proyecto autorizado y facturación habilitada. Descargue el ZIP V4 y entre en su carpeta raíz. Para inspeccionar las operaciones sin usar red ni credenciales ejecute el plan:

```sh
bash infra/ensayo-completo.sh --plan
```

Con `PROJECT_ID` y `REGION` definidos para la cuenta y el destino elegidos, la ejecución que puede generar cargos es:

```sh
bash infra/ensayo-completo.sh --execute \
  --project "$PROJECT_ID" --region "$REGION" --budget-usd 5
```

La orden verifica los modelos y las herramientas, construye la imagen, sirve una revisión privada y realiza hasta seis generaciones. En la ventana de medición configura mínimo y máximo en una instancia. Al concluir intenta reducir el mínimo y retirar sus recursos, archiva trazas y comprueba la limpieza. USD 5 es el presupuesto operativo elegido. Seis solicitudes con máximo estimado de USD 0,05 reservan hasta USD 0,30 de inferencia. Cómputo, almacenamiento, red, impuestos y facturación final dependen de Google Cloud.

Si la ejecución quedó parcial, preserve el estado local y ejecute `bash infra/ensayo-completo.sh --recover --project "$PROJECT_ID" --region "$REGION"`. Esta orden recoge evidencia y reintenta la limpieza sin repetir generaciones. El expediente distingue `verified` de `partial`. En **Entregables → Verificar mi ensayo de Google Cloud** abra los archivos `acceptance.json` y `logs.json` extraídos del paquete. El visor cruza seis UUID, niveles, revisión, modelos, tokens y estimaciones. La autenticidad y la factura se contrastan en la cuenta original. [Entrada y permisos](ensayo-gcp-v4.md) · [Visor](visor-gcp-v4.md) · [Ensayo de escalado por separado](prueba-escalado.md)

## CI, contenedor y reproducción

El workflow de GitHub Actions realiza build, pruebas, verificación de despliegue y escaneo de la imagen. El CD se habilita expresamente en un repositorio del operador con `ENABLE_GCP_DEPLOY` y variables de proyecto, región, repositorio, identidad federada e identidad de servicio. El rol de ejecución debe poder invocar los modelos. El expediente OCI 4.1 identifica la revisión candidata, los digests, las comprobaciones HTTP, las pruebas y el escaneo de la imagen. [Imagen y verificación de 4.1](contenedor-v4.1.md) Para una revisión posterior, repita escaneo y comprobaciones sobre el digest efectivamente desplegado. Para recuperación operativa, Cloud Run permite devolver el tráfico a una revisión sana. [Workflow](../.github/workflows/cloud-run.yml) · [Configuración GCP por etapas](despliegue-laboratorio.md) · [Control histórico V4](contenedor-v4.md)

| Verificación | Comando o evidencia |
| --- | --- |
| API y carga HTTP demo | `node infra/smoke.mjs http://127.0.0.1:8080` y `node scripts/load.mjs --url http://127.0.0.1:8080 --concurrency 3` |
| Banco ciego de clasificación | [Comando y huellas del motor](evaluacion-ciega-v4.md) |
| Generación emparejada con Ollama | [Configuración, semilla y tiempos](experimento-politicas-v4.md) |
| Imagen local | `docker build -t nexo-router:v4 .` y `docker run --rm -p 127.0.0.1:8080:8080 nexo-router:v4` |
