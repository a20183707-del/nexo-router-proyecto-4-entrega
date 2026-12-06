# Arquitectura de Nexo Router V4

El laboratorio acepta consultas de hasta 12 000 caracteres, clasifica su complejidad y elige una herramienta o un modelo. El núcleo compartido se ejecuta en el navegador, el Worker de Sites y el servicio Node. El visor de aceptación GCP procesa los archivos que el operador elige en su navegador.

## Flujo de una consulta

```mermaid
flowchart TD
  WEB["Laboratorio web"]
  API["Router API · Cloud Run o Worker"]
  CL["Clasificar tipo y complejidad"]
  TOOLS["Respuesta local verificada"]
  SELECT["Seleccionar nivel de modelo"]
  ECO["Nivel económico"]
  MED["Nivel intermedio"]
  PRE["Nivel premium"]
  BACK["Resolver motor disponible"]
  CACHE["Consultar caché de sesión opcional"]
  DEVICE["Modelo en dispositivo · CPU o GPU"]
  HIT["Reutilizar respuesta"]
  EXEC["Invocar modelo seleccionado"]
  VERTEX["Vertex AI · modelo gestionado"]
  OLLAMA["Ollama · modelo local"]
  CHECK["Validar salida cuando corresponda"]
  STORE["Guardar en caché si es elegible"]
  OUT["Entregar respuesta o informar error"]
  SESSION["Observabilidad de la pestaña"]
  LOG["Cloud Logging · servicio en Cloud Run"]
  WEB --> CL
  API --> CL
  CL -->|Requiere modelo| SELECT
  CL -->|Herramienta cubierta| TOOLS
  SELECT --> ECO
  SELECT --> MED
  SELECT --> PRE
  ECO --> BACK
  MED --> BACK
  PRE --> BACK
  BACK -->|Servidor| CACHE
  BACK -->|Navegador| DEVICE
  CACHE -->|Acierto| HIT
  CACHE -->|Fallo u omitida| EXEC
  EXEC --> VERTEX
  EXEC --> OLLAMA
  VERTEX --> CHECK
  OLLAMA --> CHECK
  CHECK --> STORE
  CHECK -->|Sin escritura| OUT
  STORE --> OUT
  HIT --> OUT
  DEVICE --> OUT
  TOOLS --> OUT
  OUT -->|Interfaz web| SESSION
  OUT -->|Servidor GCP| LOG
  %% canvas 940 1188
  %% pos WEB 250 46 245 entry
  %% pos API 645 46 265 entry
  %% pos CL 435 145 290 logic
  %% pos TOOLS 765 243 247 local
  %% pos SELECT 355 243 270 logic
  %% pos ECO 150 340 207 tier
  %% pos MED 395 340 207 tier
  %% pos PRE 640 340 207 tier
  %% pos BACK 395 437 270 logic
  %% pos CACHE 320 535 278 cache
  %% pos DEVICE 745 535 244 local
  %% pos HIT 125 637 178 cache
  %% pos EXEC 437 637 250 logic
  %% pos VERTEX 304 740 239 provider
  %% pos OLLAMA 585 740 220 provider
  %% pos CHECK 435 835 278 logic
  %% pos STORE 321 934 260 cache
  %% pos OUT 454 1036 282 output
  %% pos SESSION 245 1141 270 logs
  %% pos LOG 671 1141 289 logs
  %% via HIT>OUT L L 14,637 14,1036
  %% via DEVICE>OUT R R 894,535 894,1036
  %% via TOOLS>OUT R R 925,243 925,1036
  %% via CHECK>OUT R R 662,835 662,1036
  %% label CL>SELECT 335 190
  %% label CL>TOOLS 620 190
  %% label BACK>CACHE 317 485
  %% label BACK>DEVICE 605 485
  %% label CACHE>HIT 191 584
  %% label CACHE>EXEC 409 584
  %% label CHECK>OUT 715 912
  %% label OUT>SESSION 290 1085
  %% label OUT>LOG 614 1085
```

El gráfico reúne las entradas web y API. Los tres niveles son alternativas de enrutamiento: solo se selecciona uno por generación. En la ruta de servidor, una coincidencia de caché evita la inferencia. Si se genera una respuesta, la escritura depende de la elegibilidad y de las validaciones aplicables. El registro de la pestaña corresponde a la interfaz web; Cloud Logging recibe los eventos que emite el servicio cuando se despliega en Cloud Run. La rama de dispositivo requiere autorización y ejecución en el navegador. Vertex AI y Cloud Run representan el diseño gestionado; la evidencia de una cuenta concreta se comprueba con el paquete de aceptación.


`POST /api/ask` usa resolución automática. Los cálculos, el glosario y los avisos cubiertos devuelven su procedencia y cero llamadas a proveedor. Para generación, selecciona un motor configurado o informa al cliente que se requiere el dispositivo. En modo explícito `ollama` o `live`, una pregunta aritmética llega al modelo y solo una respuesta inequívocamente correcta es elegible para caché. La respuesta conservada y los tokens originales identifican la generación pagada o ejecutada. `POST /api/route` conserva el modo de demostración predeterminado. [Validación de resultados](validacion-aritmetica-v4.md) · [Soporte y fuentes](soporte-verificado.md)

## Clasificador y catálogo

V4 ofrece reglas, TF-IDF con reglas, embeddings locales de V3 y el semántico calibrado. El último combina vectores POTION de 48 dimensiones con señales del texto y estima las clases económica, intermedia y premium. Para una política adaptativa propone la ruta que minimiza la penalización esperada. La matriz penaliza más degradar premium a económico que escalar económico a premium. Los umbrales iniciales son 35 y 70. Fijar una estrategia permite forzar un nivel. Los 126 casos de desarrollo y los 75 del banco ciego tienen expedientes y huellas diferentes. [Protocolo de ajuste](../core/balanced/protocolo.md) · [Banco ciego](evaluacion-ciega-v4.md)

| Función | Lugar y datos observables |
| --- | --- |
| Clasificar | Código local y vectores compactos. Se registran clase, nivel y motivos. |
| Responder con modelo | Cuenta gestionada con catálogo, Ollama en loopback, o navegador con pesos autorizados. Se distinguen latencia de la API, tokens del motor y cifras hipotéticas de catálogo. |
| Reutilizar | Memoria de una instancia, máximo 128 entradas de cinco minutos. Clave con sesión, modelo, identidad y configuración. En aritmética solo se guarda una respuesta confirmada. |
| Observar | Metadatos de hasta 200 eventos de pestaña y registros estructurados por UUID. En GCP, Cloud Logging y Cloud Monitoring requieren una revisión ejecutada. |
| Aceptar una revisión | El ensayo autorizado produce paquete de aceptación, trazas y estado de limpieza. El visor local comprueba coherencia y recalcula importes de catálogo. |

En Cloud Run, la configuración de referencia permite 1 vCPU, 512 MiB, concurrencia 32 y entre una y tres instancias. La ejecución de aceptación de presupuesto acotado usa mínimo y máximo de una instancia durante la ventana de medida y procura retirar sus recursos al finalizar. Medir crecimiento de réplicas requiere el experimento de escalado separado y sus series de Monitoring. [Administración](guia-administrador.md) · [Entrada del ensayo GCP](ensayo-gcp-v4.md) · [Escalado](prueba-escalado.md)

## Qué responde cada expediente

| Pregunta | Ensayo y unidad de observación |
| --- | --- |
| ¿Qué nivel elige para consultas nuevas? | 75 consultas independientes y dos clasificadores sobre cada texto. [Medición ciega](evidencia/evaluacion-ciega-v4.json) |
| ¿Qué cambia en la respuesta y el gasto modelado? | 12 consultas fijadas, dos respuestas Ollama por consulta, 24 inferencias secuenciales. [Políticas con generación](evidencia/experimento-politicas-v4.json) |
| ¿Qué se comprobó en concurrencia? | En V3 se observaron generaciones de distintos modelos entrelazadas. El ensayo HTTP de demostración mide RTT bajo concurrencia. [Paralelismo V3](experimento-paralelo.md) |
| ¿Qué se desplegó en GCP? | Revise el paquete de la cuenta y cruce sus UUID y revisión con los registros del proveedor. [Visor de aceptación](visor-gcp-v4.md) |
