# Nexo con Amazon Bedrock

El laboratorio de Sites conserva su audiencia restringida. El Worker remite las consultas gestionadas a API Gateway y mantiene el acceso a los modos locales del laboratorio. Lambda comparte el clasificador semántico, los umbrales y el selector de costos de Nexo.

```mermaid
flowchart LR
  A[Usuario autorizado] --> B[Site de Nexo]
  B --> C[API Gateway]
  C --> D[Lambda y clasificador]
  D -->|Económico| E[Nova Lite]
  D -->|Estándar| F[gpt-oss-20b]
  D -->|Premium| G[gpt-oss-120b]
  D --> H[CloudWatch Logs]
```

La región predeterminada de API Gateway, Lambda y Bedrock es Ohio (`us-east-2`). El rol de ejecución limita el acceso a los tres modelos con inferencia directa y al grupo de registros de la función. El Site guarda la credencial del puente como secreto. Lambda almacena únicamente su huella SHA-256 y exige la credencial para acceder a la API.

**Selección de modelo** ejecuta el clasificador semántico calibrado y el selector en el servidor. La acción devuelve clase, puntaje, nivel y modelo recomendado con cero llamadas de generación. En el **Laboratorio**, Amazon Bedrock ejecuta una vez el modelo seleccionado para redactar la respuesta. Los dos recorridos comparten las mismas reglas de clasificación.

El modo **Amazon Bedrock** aplica un tope estimado de USD 0,004 por consulta antes de generar. El presupuesto de entrada reserva un token por byte UTF-8 y 256 tokens adicionales para el formato. El presupuesto de salida de gpt-oss es de 640, 1.536 o 3.072 tokens según la complejidad, con esfuerzo de razonamiento bajo. La instrucción del proveedor pide presentar primero la respuesta o recomendación y el respaldo si corresponde. El costo observado se calcula con el uso informado por Bedrock. Las tarifas se expresan por millón de tokens. [Tarifas de Bedrock](https://aws.amazon.com/bedrock/pricing/)

| Nivel | Modelo | Entrada USD | Salida USD |
|---|---|---:|---:|
| Económico | Amazon Nova Lite | 0,06 | 0,24 |
| Estándar | OpenAI gpt-oss-20b | 0,07 | 0,30 |
| Premium | OpenAI gpt-oss-120b | 0,15 | 0,60 |

Genera el paquete reproducible con `python infra/aws/package.py infra/aws/lambda.zip`. Coloca `bridge.sha256` junto a `deploy.sh` y `stack.yml`. La huella se calcula sobre una credencial aleatoria del servidor. Configura la credencial en `NEXO_AWS_BRIDGE` y la salida `ApiOrigin` en `NEXO_AWS_ORIGIN` mediante las variables del Site. El workflow de GitHub Actions se puede configurar con la variable `NEXO_DEPLOY_ROLE_ARN` del repositorio privado, bajo Settings → Secrets and variables → Actions. El trabajo de despliegue exige un inicio manual desde la rama predeterminada. Actualiza el ZIP en el stack existente y conserva la plantilla y los valores configurados en AWS, incluido el valor de `BridgeSha256`. Limita el rol OIDC al repositorio y a esa rama con `StringEquals` para `sub` y `aud`. Los repositorios nuevos usan el identificador inmutable de propietario y repositorio cuando GitHub lo incluye en el token. [Referencia de OIDC](https://docs.github.com/en/actions/reference/security/oidc)

CloudWatch Logs conserva las trazas durante siete días. Busca `event=route` y compara `requestId`, `tier`, `modelId`, `provider`, `inputTokens`, `outputTokens`, `latencyMs` y `costUsd` con cada resultado. El campo `costUsd` es una estimación calculada con tokens del proveedor y tarifas del catálogo. Las respuestas y los textos de consulta quedan fuera de esos registros.

`node infra/aws/evaluate.mjs` muestra el plan sin invocar AWS. `--classify-only` verifica tres entradas por IAM con cero llamadas a Bedrock. `--live --output <archivo>` ejecuta 12 casos pareados y 12 envíos concurrentes con un máximo estimado de USD 0,0025 por llamada y sin reintentos automáticos de inferencia. El informe registra los textos generados, ROUGE-L, controles de contenido, exactitud de ruta, costo, latencias y throughput. `evaluate-warm.sh` ejecuta el mismo ensayo mediante un alias temporal con una instancia precalentada. Con el argumento `--classify-only` verifica que la instancia esté lista y clasifica tres entradas, con cero generaciones de Bedrock. `NEXO_LAMBDA_TRACE_MODE=Active` es la opción de despliegue para muestrear trazas X-Ray.
