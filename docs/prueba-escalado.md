# Prueba opcional de escalado y arranque de Cloud Run

El plan consulta únicamente la configuración local y funciona sin credenciales. La corrida real está pendiente. El [ensayo completo de Cloud Shell](ensayo-gcp-v4.md) integra esta medición mediante `--measure-scaling`. Su aceptación de Vertex mantiene máximo uno y la fase posterior de GET establece máximo dos. El uso independiente descrito aquí conserva el perfil de GET de estado ordinarios.

```sh
node scripts/measure-scaling.mjs --plan
node --test tests/measure-scaling.test.mjs
```

## Laboratorio y autorización

Utiliza un servicio de pruebas propio, ya desplegado, con permiso para generar carga y presupuesto para Cloud Run, red y observabilidad. El servicio debe tener mínimo de cero, un máximo explícito de dos o más y el 100 % del tráfico en una sola revisión. El ensayo lee esos valores desde la API de Cloud Run. No despliega, actualiza ni elimina recursos. La carga consiste exclusivamente en `GET /api/status`; consulta la configuración del router sin invocar modelos.

Para ejecutar, define en el entorno un ID token IAM para la URI de ese servicio en `ROUTER_ID_TOKEN` y un OAuth access token de lectura en `GCP_READ_ACCESS_TOKEN`. Se necesitan permisos para invocar el servicio, leer el servicio y su revisión, y listar series de Cloud Monitoring. El programa obtiene la URI canónica del servicio desde Cloud Run, envía las credenciales correspondientes únicamente a su destino y rechaza redirecciones.

```sh
node scripts/measure-scaling.mjs --execute \
  --project PROYECTO --region us-central1 --service SERVICIO \
  --requests 120 --concurrency 8 --seconds 60 --wait-seconds 150 \
  > escala-cloud-run.json
```

La ejecución mide el primer GET por separado. Después envía oleadas espaciadas hasta agotar el número de solicitudes o el tiempo de carga. Tras un error detiene las oleadas siguientes y conserva los resultados recibidos. Admite entre 3 y 480 GET, concurrencia entre 1 y 16, y hasta 90 segundos de carga. Cada solicitud de aplicación tiene un máximo de 10 segundos, acotado también por el tiempo restante. La espera posterior para que aparezcan las métricas admite entre 0 y 180 segundos. Las lecturas de control tienen límites independientes de 8 segundos y hasta dos páginas por consulta de series. El tiempo de carga y la espera no incluyen esas lecturas.

## Lectura de evidencia

- **Respuesta del cliente.** El JSON conserva los milisegundos del primer GET, las latencias de los siguientes, p50/p95, errores y GET correctos por segundo en toda la ventana de carga, incluidas pausas. Se incluye el detalle por solicitud.
- **Número de instancias.** Se consulta `run.googleapis.com/container/instance_count` filtrado al proyecto, región, servicio y revisión. Para afirmar un aumento se requiere una muestra anterior reciente con ambos estados (activo e inactivo) y una posterior con un total observado superior de al menos dos. Valores ausentes no se sustituyen por ceros en la muestra anterior. Si la transición abarca el inicio de la carga, se registra así y el momento exacto del aumento queda abierto. Solo dos observaciones dentro de la ventana permiten situar el aumento durante la ejecución. La coexistencia de varias instancias sin un punto anterior completo se informa por separado.
- **Arranque.** La métrica `run.googleapis.com/container/startup_latencies` registra observaciones de arranque. Una ventana de muestra enteramente contenida en la prueba permite afirmar que arrancó un contenedor de esa revisión en ese intervalo. Si la muestra abarca tiempo ajeno a la corrida se informa solo el solapamiento. El programa deja sin atribuir el arranque en frío del primer GET; su latencia también incluye red y puede haber instancias calientes.
- **Límites.** Las métricas se muestrean aproximadamente cada minuto y pueden requerir hasta otros dos minutos para publicarse. El reporte distingue falta de muestras, permisos o errores y ausencia de aumento demostrable. Conserva el identificador de corrida, la revisión y los tiempos UTC para consultar más tarde en Metrics Explorer. Tráfico simultáneo y arranques originados por otras solicitudes pueden contribuir a las métricas. Si el límite de concurrencia de la revisión es alto, una sola instancia puede absorber toda la prueba.

Referencias oficiales de Google Cloud: [servicios y revisiones](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.services), [consulta de series](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.timeSeries/list) y [catálogo de métricas Run](https://docs.cloud.google.com/monitoring/api/metrics_gcp_p_z).
