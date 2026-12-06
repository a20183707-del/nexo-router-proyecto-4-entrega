# Laboratorio privado de Cloud Run y Vertex AI

El plan se puede ejecutar sin red. Las demás acciones se destinan a un proyecto GCP seleccionado por su titular. El ensayo reserva **USD 0,30 de inferencia estimada** para seis generaciones de hasta USD 0,05 con las tarifas declaradas. El presupuesto operativo autorizado de **USD 5** incluye el resto de rubros. Google Cloud puede facturar cómputo, almacenamiento de la imagen, red, registros, impuestos o condiciones particulares. El script no impone un corte global de facturación. Revise los precios aplicables de la cuenta antes de comenzar. [Vertex AI](https://cloud.google.com/vertex-ai/generative-ai/pricing) · [Cloud Run](https://cloud.google.com/run/pricing) · [Artifact Registry](https://cloud.google.com/artifact-registry/pricing)

## Plan sin cargos

Descomprima el ZIP y abra su carpeta raíz, donde se encuentra `package.json`. Requiere Bash para el plan. Los tests utilizan Node 22 o posterior.

```bash
bash infra/lab-gcp.sh --plan
node --test tests/lab-gcp.test.mjs tests/acceptance-live.test.mjs
```

## Preparación

Use Cloud Shell con Docker local, Node 22+, Bash, `gcloud`, `jq`, `flock`, `curl` y `timeout`. Mantenga la sesión y su directorio persistente durante el ensayo. El proyecto debe tener facturación habilitada por su titular. El script no crea proyectos ni conecta, desactiva o modifica cuentas de facturación.

La identidad del operador necesita permisos para habilitar API de proyecto, administrar un repositorio de Artifact Registry, crear y retirar la cuenta de servicio del laboratorio, conceder y retirar su rol en el proyecto, actuar como esa cuenta, administrar Cloud Run con IAM e invocar el servicio privado. Para `deploy` el operador debe poder ejecutar countTokens en Vertex. Para `evidence` necesita leer los registros correspondientes. El script asigna a la cuenta de ejecución exclusiva el rol `roles/aiplatform.user`. Use un proyecto de laboratorio dedicado en el que estos permisos estén autorizados. Las cuatro APIs habilitadas en `configure` quedan habilitadas tras la limpieza, para conservar las dependencias de otros servicios del proyecto.

En Cloud Shell se usa la cuenta activa de gcloud. Una identidad federada puede autenticar gcloud mediante WIF y entregar un token de identidad de corta duración en `ROUTER_ID_TOKEN` con el origen del servicio como audiencia antes de `accept`. Los secretos se entregan por el entorno. La guía administrativa contiene el flujo CI/CD independiente. [Acceso privado de desarrolladores](https://docs.cloud.google.com/run/docs/authenticating/developers) · [Autenticación WIF](https://github.com/google-github-actions/auth)

```bash
read -rp 'ID del proyecto de prueba con facturación autorizada: ' GCP_PROJECT_ID
read -rp 'Región del servicio Cloud Run: ' GCP_REGION
VERTEX_LOCATION=global
export GCP_PROJECT_ID GCP_REGION VERTEX_LOCATION
export NEXO_LAB_BUDGET_USD=5
export ROUTER_CATALOG_FILE="$PWD/infra/catalogo-vertex-global.json"
```

## Catálogo verificable

En el catálogo de su cuenta y ubicación elija tres modelos Gemini de generación de texto de diferentes niveles que admitan countTokens y generateContent. Compruebe que el precio de texto corto estándar corresponde al endpoint y a sus condiciones. Copie **USD por millón de tokens** de entrada y salida (incluido razonamiento facturable cuando aplique), URL oficial de precios y fecha de consulta por nivel. Para un contrato con descuentos, el precio comparado y la factura pueden diferir. El catálogo se declara expresamente y no copia los IDs retirados del catálogo académico.

El [catálogo global incluido en el ZIP](../infra/catalogo-vertex-global.json) está listo para el preflight de la cuenta. Corresponde al precio estándar de texto con entrada de hasta 200 000 tokens, servicio global y sin caché. El 24 de noviembre de 2026 se comprobaron Gemini 3.1 Flash-Lite (USD 0,25/1,50), Gemini 3.5 Flash (USD 1,50/9,00) y Gemini 3.1 Pro Preview (USD 2,00/12,00) por millón de tokens de entrada/salida. El último ID está en etapa preliminar. [Precios publicados](https://cloud.google.com/model-garden/pricing?hl=es-419) · [Identificadores y etapa](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-3-5-flash)

Para usar el catálogo incluido, mantenga la ubicación `global` y continúe directamente al ensayo. Si necesita otro catálogo, seleccione un archivo propio fuera del ZIP. Ejemplo opcional:

```bash
umask 077
export ROUTER_CATALOG_FILE="$HOME/nexo-catalogo-propio.json"
catalog='{}'
for tier in economy standard premium; do
  read -rp "$tier: ID exacto habilitado por el proyecto: " model_id
  read -rp 'USD/millón entrada: ' input_rate
  read -rp 'USD/millón salida: ' output_rate
  read -rp 'URL oficial de precios Google Cloud consultada: ' source
  read -rp 'Fecha de comprobación de esa tarifa (AAAA-MM-DD): ' checked
  catalog=$(jq --arg tier "$tier" --arg id "$model_id" --arg src "$source" \
    --arg checked "$checked" --arg loc "$VERTEX_LOCATION" --argjson input "$input_rate" --argjson output "$output_rate" \
    '.[$tier]={id:$id,name:$id,inputRate:$input,outputRate:$output,priceLocation:$loc,priceSource:$src,priceCheckedOn:$checked}' <<<"$catalog") || break
done
printf '%s\n' "$catalog" > "$ROUTER_CATALOG_FILE"
node infra/lab-catalog.mjs check "$ROUTER_CATALOG_FILE" "$GCP_PROJECT_ID" "$VERTEX_LOCATION"
```

El chequeo local valida forma, tres IDs distintos, tarifas positivas no decrecientes, dominio oficial y fecha. No interpreta ni extrae el precio de la página. Durante `deploy` se envía una petición de conteo del texto «Hola» por modelo a la ubicación explícita y se conserva el resultado. Esa operación comprueba el endpoint de conteo con la identidad del operador. La generación mediante la identidad de ejecución queda validada solo si se completa la aceptación.

## Ensayo y cierre

Cada orden representa una acción explícita. La sesión siguiente usa un bloque con cierre también ante error. Ejecútelo una sola vez cuando se hayan confirmado proyecto, permisos, precios y presupuesto.

```bash
(
  set -e
  trap 'bash infra/lab-gcp.sh cleanup' EXIT
  bash infra/lab-gcp.sh configure
  bash infra/lab-gcp.sh build
  bash infra/lab-gcp.sh deploy
  bash infra/lab-gcp.sh accept
  bash infra/lab-gcp.sh evidence
)
```

| Acción | Recursos, límites y evidencia |
| --- | --- |
| configure | Genera un identificador aleatorio y nombres exclusivos. Crea el repositorio y la identidad y comprueba propiedad. |
| build | Docker compila y prueba en la máquina de Cloud Shell. Publica una imagen y conserva el digest. |
| deploy | Ejecuta tres countTokens y publica el servicio privado por digest con mínimo 0, máximo 1, concurrencia 3, 1 vCPU y 512 MiB. |
| accept | Comprueba rechazo al acceso anónimo. Marca un único intento. Sube el mínimo a 1, ejecuta tres consultas adaptativas y tres premium y vuelve a mínimo 0 incluso ante fallo controlado. No reintenta la generación. |
| evidence | Recupera de Cloud Logging los IDs exitosos del JSON y filtra los campos operativos. La ingestión puede tardar. Un resultado vacío no demuestra ausencia de llamadas. |
| cool | Lleva a cero el mínimo del servicio propio en una recuperación manual. |
| cleanup | Borra recursos exclusivos y el enlace IAM del laboratorio. Rechaza colisiones y contenido inesperado. Conserva archivos locales y las API habilitadas. |

Los archivos de estado y evidencia se guardan bajo `${XDG_STATE_HOME:-$HOME/.local/state}/nexo-router-lab/PROYECTO/REGIÓN`. Se incluyen `preflight.json`, digest, descripción del servicio frío y caliente, `acceptance.json`, descripción después de volver a cero y `logs.json` cuando se consultó la evidencia. El informe de aceptación puede quedar incompleto si la red falla. Las solicitudes que llegaron al proveedor pueden facturarse aun entonces. No comparta credenciales de gcloud, el archivo de bloqueo ni el control local de propiedad.

Si Cloud Shell se interrumpe abruptamente o pierde conectividad después de calentar el servicio, la trampa local podría no ejecutarse. Recupere el estado persistente y ejecute `cool` y `cleanup` con las mismas variables. Verifique la desaparición de servicio, repositorio y cuenta. Los costos acumulados se concilian posteriormente con Cloud Billing. Este ensayo limita a una instancia para proteger el presupuesto. Para medir autoescalado durante una ventana posterior de la misma sesión, use el [ensayo integrado](ensayo-gcp-v4.md) con `--measure-scaling`. [Evidencia de aceptación](aceptacion-nube.md)

La [medición de escalado y arranque](prueba-escalado.md) compara la primera solicitud con las posteriores y contrasta la carga con métricas de instancias en un servicio de prueba que admita al menos dos réplicas.
