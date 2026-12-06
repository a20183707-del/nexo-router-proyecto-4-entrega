# Un ensayo GCP desde Cloud Shell

La entrega incluye una orden que construye Nexo, despliega un servicio privado, compara dos estrategias sobre tres consultas y retira los recursos creados. En el entorno de desarrollo se ejecutaron pruebas offline y con dobles de Google Cloud. Los datos de una corrida real se obtienen al ejecutarla en el proyecto autorizado. [Entrada de Cloud Shell](../infra/ensayo-completo.sh) · [Pruebas de la orquestación](../tests/ensayo-completo.test.mjs)

## Iniciar

Abra Cloud Shell, suba y extraiga el ZIP fuente de Nexo y entre en la carpeta que contiene `package.json`. El plan funciona sin proyecto, facturación, credenciales ni llamadas de red.

```bash
bash infra/ensayo-completo.sh --plan
```

Para ejecutar, el operador necesita un proyecto existente con facturación y permisos de Service Usage, IAM de proyecto y cuenta de servicio, Artifact Registry, Cloud Run, Vertex AI y lectura de Cloud Logging. Debe poder invocar el servicio privado. Se requieren Docker disponible, Node 22+, Bash, `gcloud`, `jq`, `flock`, `curl`, `timeout`, `tar` y `sha256sum`. Cloud Shell mantiene el estado en el directorio personal. Si la cuenta de la organización se autentica con WIF, `gcloud` debe poder emitir un token de invocación con la audiencia apropiada, o la identidad puede entregar ese token temporal en `ROUTER_ID_TOKEN` durante la aceptación. El catálogo global incluido describe modelos y tarifas verificables por millón de tokens. Compruebe los precios vigentes y, si cambiaron, suministre su catálogo fechado. El ensayo comprueba tres endpoints de conteo antes del despliegue. [Permisos, catálogo y precios](despliegue-laboratorio.md) · [Acceso privado para desarrolladores](https://docs.cloud.google.com/run/docs/authenticating/developers)

```bash
read -rp 'ID del proyecto GCP autorizado: ' PROJECT_ID
read -rp 'Región de Cloud Run, por ejemplo us-central1: ' REGION
bash infra/ensayo-completo.sh --execute \
  --project "$PROJECT_ID" --region "$REGION" --budget-usd 5 \
  --vertex-location global --catalog "$PWD/infra/catalogo-vertex-global.json" \
  --output "$HOME/nexo-evidencias"
```

La orden hace una sola tentativa en cada combinación de proyecto, región y estado persistente. Una repetición de `--execute` se detiene antes de generar texto. Si falla la primera ronda, no envía la segunda. El presupuesto **USD 5** corresponde al objetivo operativo total. La aplicación limita las seis solicitudes a **USD 0,30 de inferencia estimada**. Cloud Run, Artifact Registry, registros, red, impuestos y diferencias contractuales se concilian posteriormente en Cloud Billing. El presupuesto operativo no impone un límite global de Google Cloud. [Precios de Vertex](https://cloud.google.com/vertex-ai/generative-ai/pricing) · [Precios de Cloud Run](https://cloud.google.com/run/pricing)

## Lo que ocurre durante la sesión

1. Habilita las cuatro API necesarias en el proyecto indicado. Crea un repositorio, una cuenta de servicio y un servicio con nombres exclusivos. Comprueba la propiedad antes de cambiar o borrar recursos. Construye en Docker local de Cloud Shell y publica por digest.
2. Despliega con mínimo cero, máximo una instancia y concurrencia tres. El endpoint anónimo debe rechazar la solicitud. Durante la aceptación sube el mínimo a uno. Envía tres solicitudes adaptativas concurrentes y, si terminan correctamente, las mismas tres a premium fijo. Comprueba IDs, modelos, tokens, tarifas y respuestas.
3. Persiste cada respuesta validada al recibirla. Vuelve a mínimo cero, consulta logs por servicio, región y ventana y comprueba la correspondencia de UUID, modelo, nivel, tokens y costo. La coincidencia con los seis logs permite verificar todas las solicitudes. Un error o una carencia en Logging deja el expediente parcial.
4. Elimina el servicio, el repositorio con la imagen propia, el enlace IAM de Vertex y la cuenta exclusivos. Comprueba por inventario que los tres recursos estén ausentes y que el enlace del rol se haya retirado. Las API del proyecto quedan habilitadas. Conserva el control de propiedad en Cloud Shell para recuperación. No crea tareas recurrentes. La aceptación de Vertex mantiene máximo una instancia. La opción de escalado activa una segunda fase, descrita a continuación.

## Medir autoescalado y arranque

Para incluir el punto de autoescalado del enunciado, agregue `--measure-scaling` a la misma orden **antes del primer intento**. Elija esta variante o la anterior. `--recover` conserva las mediciones y nunca repite la carga.

```bash
bash infra/ensayo-completo.sh --execute --measure-scaling \
  --project "$PROJECT_ID" --region "$REGION" --budget-usd 5 \
  --catalog "$PWD/infra/catalogo-vertex-global.json" --output "$HOME/nexo-evidencias"
```

- **Ventana.** Después de las seis generaciones validadas, habilita la API de Cloud Monitoring y actualiza el mismo servicio privado a una revisión de medición sin variables de Vertex. El mínimo se configura en cero, los máximos de servicio y revisión en dos y la concurrencia en uno. Para empezar se verifican la URI de Google, la revisión con el 100 % del tráfico, la configuración efectiva y el permiso de lectura de métricas. El operador requiere `monitoring.timeSeries.list`, incluido en `roles/monitoring.viewer`, además de los permisos de la aceptación.
- **Carga.** Envía hasta 300 GET a `/api/status` durante hasta 90 segundos, con un máximo de ocho simultáneos y cero generaciones. Los primeros cuatro GET son ordinarios y secuenciales. Los siguientes llevan `?probe=scaling`; la revisión mantiene cada uno 400 ms mediante una espera local fija para sostener concurrencia. El origen devuelve una marca del proceso y la revisión. El cliente rechaza una marca ajena o una respuesta con el proveedor activo. Los tiempos de la carga sintética incluyen esa espera.
- **Primera respuesta y posteriores.** `startupComparison` informa la primera latencia ordinaria, si fue el primer GET de estado registrado por ese proceso y p50/p95 de las solicitudes ordinarias posteriores al mismo proceso. La atribución de un arranque en frío de plataforma a un GET individual queda sin confirmar. La distribución de arranque de Monitoring y sus intervalos complementan la comparación.
- **Métricas.** Tras 150 segundos sin tráfico de la sonda se leen `run.googleapis.com/container/instance_count` y `run.googleapis.com/container/startup_latencies` por proyecto, región, servicio y revisión. El reporte conserva muestras, límites inferiores, errores y horas UTC. El minutaje de muestreo puede ocultar una transición corta. Se archivan identificadores de proceso que atendieron la carga, sin usarlos para inventar muestras de Monitoring.
- **Cierre.** Se restaura mínimo cero, máximo uno y concurrencia tres, y se verifica la configuración antes de retirar los recursos. La retirada y su comprobación también se intentan si fracasa la medición. El presupuesto operativo total sigue en USD 5. Cada GET y el tiempo de las instancias pueden tener costo de Cloud Run. Los límites configurados y el comportamiento durante despliegues se interpretan según las especificaciones del servicio. [Métricas de Cloud Run](https://docs.cloud.google.com/run/docs/monitoring) · [Límites de instancias](https://docs.cloud.google.com/run/docs/configuring/max-instances-limits)

`resumen.json.horizontalScaling.result` contiene **observado** si Monitoring muestra un aumento hasta dos o más instancias entre dos observaciones dentro de la ventana; **no observado** si existen muestras sin esa transición demostrada, o **sin datos** si faltan muestras utilizables, lectura o verificación de origen. El informe conserva por separado una coexistencia de varias instancias o una transición que abarca el inicio de la carga. Con el perfil por defecto figura **no solicitado**. La evidencia de escalado real del proyecto se incorpora sólo después de ejecutar ese perfil en una cuenta autorizada. [Criterios de interpretación y prueba independiente](prueba-escalado.md)

## Ver el servicio privado

Durante el intervalo en que el servicio está desplegado, su estado local `service.json` contiene la URL y el nombre. La sesión automatizada continúa con la retirada. Para observar la portada durante ese intervalo puede usar una segunda pestaña de Cloud Shell con la misma cuenta y región. La vista previa web del puerto 8080 abre el proxy autenticado. Termine el proxy con Ctrl+C. Después de la retirada la URL histórica permanece en el paquete.

```bash
state="${XDG_STATE_HOME:-$HOME/.local/state}/nexo-v4/$PROJECT_ID/$REGION/privado/nexo-router-lab/$PROJECT_ID/$REGION"
SERVICE=$(jq -er '.metadata.name' "$state/service.json")
gcloud run services proxy "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --port 8080
```

[Proxy de servicios privados](https://docs.cloud.google.com/sdk/gcloud/reference/run/services/proxy)

## Interrupción, recuperación y registros

Si falla una etapa, el proceso intenta enfriar y limpiar. Conserva las respuestas parciales y empaqueta lo disponible. Una pérdida de la sesión, de IAM o de conectividad puede impedir ejecutar o verificar la limpieza. Para recuperarla, entre con la misma cuenta de Cloud Shell y su almacenamiento persistente, vuelva a la carpeta del proyecto y ejecute:

```bash
bash infra/ensayo-completo.sh --recover --project "$PROJECT_ID" --region "$REGION" --output "$HOME/nexo-evidencias"
```

La recuperación vuelve a consultar logs y recursos, intenta la retirada donde corresponda y emite un archivo nuevo. No invoca modelos ni vuelve a desplegar. Si un digest, una etiqueta o el control de propiedad no concuerdan, conserva el recurso afectado y devuelve el estado parcial. Un resultado parcial también puede significar que la limpieza ya quedó verificada pero faltan solicitudes o trazas. Los importes desconocidos figuran como `null`. Si se perdió el directorio de control, recupérelo de su copia privada antes de usar la retirada automática.

Para recuperar más tarde los logs, ejecute otra vez `--recover` antes de que venza la retención configurada de Cloud Logging. También puede buscar un UUID en Logs Explorer, aun después de que se retire el servicio, sustituyendo los tres textos por los que figuran en el expediente.

```text
resource.type="cloud_run_revision"
resource.labels.service_name="NOMBRE_DEL_SERVICIO"
resource.labels.location="REGION_DEL_SERVICIO"
jsonPayload.requestId="UUID_DE_ACCEPTANCE_JSON"
```

[Cloud Run y Cloud Logging](https://docs.cloud.google.com/run/docs/logging)

## Entrega al docente

El proceso imprime la ruta exacta del archivo `nexo-…tar.gz` y si la verificación quedó `verified` o `partial`. Copie esa ruta al comando siguiente. El contenido se limita a los datos del ensayo, sin tokens IAM, credenciales Docker ni registros de propiedad. El identificador del proyecto y la URL histórica sí forman parte de la evidencia.

```bash
read -rp 'Ruta exacta del TAR.GZ impresa al finalizar: ' ARCHIVO
cloudshell download "$ARCHIVO"
revisar=$(mktemp -d)
tar -xzf "$ARCHIVO" -C "$revisar"
(cd "$revisar" && sha256sum -c SHA256SUMS)
jq . "$revisar/resumen.json"
```

| Archivo | Qué se puede comprobar |
|---|---|
| `resumen.json`, `pasos.tsv`, `SHA256SUMS` | Proyecto, región, estado, respuestas verificadas, costo estimado con tokens, código de salida de cada etapa e integridad de los archivos incluidos. |
| `acceptance.json`, `logs.json` | Dos estrategias, identificadores, modelos, tokens, latencias, ROUGE-L y gasto de inferencia calculado. Un ensayo interrumpido puede contener sólo `acceptance-progress.json` con resultados parciales. |
| `catalogo.json`, `preflight.json`, `imagen.json` | Tarifas declaradas y sus fuentes, acceso de conteo a los tres modelos y digest de imagen utilizado. |
| `escala.json`, `servicio-escalado.json`, `servicio-restaurado.json` | En el perfil optativo, revisión y límites de la carga, GET, métricas de Monitoring, comparación de latencias y restauración. |
| `servicio.json`, `servicio-min1.json`, `servicio-min0.json`, `limpieza.json` | Endpoint privado registrado, revisión, límites de instancias y verificación final de recursos e IAM. |

Presente el TAR.GZ, el resumen y la comparación recalculada por el [visor de evidencia GCP](visor-gcp-v4.md). Una factura o reporte de Cloud Billing por el período es el respaldo para los cargos monetarios reales. El ensayo aporta tokens del proveedor y una estimación al precio del catálogo. [Descargar archivos en Cloud Shell](https://docs.cloud.google.com/shell/docs/using-cloudshell-command)
