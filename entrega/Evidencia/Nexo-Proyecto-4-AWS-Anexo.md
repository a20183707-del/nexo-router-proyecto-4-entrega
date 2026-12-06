# Nexo Router en AWS · Proyecto 4

## Verificación posterior a la corrección del tiempo de espera

El 5 de diciembre de 2026 a las 19:34 de Lima se volvió a probar el Site después de desplegar el commit `db1991b6b0e9d3898690e95279f2fc63a259af29`. GitHub Actions completó la verificación y el despliegue, con 213 pruebas aprobadas, cero fallos y una omitida. CloudFormation registró `UPDATE_COMPLETE` para el paquete `lambda/39b5d9d82ef5dbe7e4d063c06f3f402d7f80a0660d889e9cbacc1e0f100df55b.zip`. [Ejecución de GitHub Actions](https://github.com/a20183707-del/nexo-router-proyecto-4-entrega/tree/main/entrega/Evidencia) · [Commit](https://github.com/a20183707-del/nexo-router-proyecto-4-entrega)

Lambda reserva dos segundos de su tiempo restante para devolver la respuesta. La prueba automatizada simula una llamada de Bedrock que tarda demasiado y verifica el error `504 PROVIDER_TIMEOUT`. También verifica que, si ya se agotó el tiempo disponible, el router no inicia una generación. La consulta real posterior al despliegue verificó el recorrido exitoso de producción. La demora se simuló en las pruebas automatizadas.

| Evidencia de la consulta compleja real | Resultado |
|---|---|
| ID de la solicitud | `8f5072fa-7e44-4819-ae73-8fd5427005d1` |
| Clasificador y ruta | Semántico calibrado · Premium (87/100) |
| Modelo y proveedor | `openai.gpt-oss-120b-1:0` · Amazon Bedrock |
| Respuesta visible | Fibra como enlace principal, respaldo 4G/LTE condicionado a cobertura y seis pasos de implementación. |
| Confirmación de CloudWatch | `partial: false`, `providerCalls: 1`, `cacheStatus: off`. |
| Tiempo, entrada y salida | 8.537,41 ms · 157 tokens de entrada · 1.232 tokens de salida. |
| Costo estimado de inferencia | USD 0,00076275 antes de créditos. |

El caso de la instancia precalentada sigue en revisión. La comprobación de solo lectura confirmó 10 ejecuciones concurrentes en Ohio, las 10 sin reservar, y ninguna configuración de concurrencia aprovisionada para Nexo. [Grupo de registros](https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#logsV2:log-groups/log-group/%252Faws%252Flambda%252Fnexo-router-lab)

## Evidencia de las primeras pruebas

**Verificación del 5 de diciembre de 2026, hora de Lima.** Site restringido, versión 16, código `ecebae21d81a73caaefb573e8f981502f178d5ec`. CloudFormation confirmó `UPDATE_COMPLETE` para `nexo-router-lab` en Ohio (`us-east-2`). CloudShell verificó la cuenta de despliegue mediante `aws sts get-caller-identity`. La API devuelve HTTP 401 sin la credencial del Site.

[Laboratorio de Nexo](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio) · [Estado del backend](https://nexo-router-lab.renzo-1234.chatgpt.site/api/status) · [Enunciado oficial](https://github.com/arojaspa76/Repo-Diseno-Infraestructura-Escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md)

El enunciado admite AWS. Cloud Run, Vertex AI y Cloud Logging corresponden a la opción Google Cloud. Esta entrega usa API Gateway, Lambda, Bedrock y CloudWatch. La arquitectura multinube es opcional.

## Pruebas en el Site

Cada fila corresponde a una respuesta real visible en el laboratorio y a una llamada de generación registrada en CloudWatch.

| Consulta | Ruta y modelo | Entrada / salida | Latencia del router | Costo de inferencia estimado |
|---|---|---:|---:|---:|
| ¿Qué es la latencia de un enlace? | Económica, 17/100 · Amazon Nova Lite | 10 / 253 | 2.778,82 ms | USD 0,00006132 |
| Redacta un aviso breve a los usuarios por el mantenimiento de un enlace. | Estándar, 52/100 · OpenAI gpt-oss-20b | 143 / 202 | 2.181,90 ms | USD 0,00007061 |
| Compara fibra y satélite para conectar una posta rural con presupuesto limitado y tres días de autonomía eléctrica. Justifica la decisión y propone un respaldo. | Premium, 87/100 · OpenAI gpt-oss-120b | 157 / 1.421 | 6.010,85 ms | USD 0,00087615 |

- **Sencilla.** Definió la latencia como el tiempo de viaje de la señal entre emisor y receptor y la expresó en milisegundos.
- **Intermedia.** Entregó un aviso con horario, impacto y marcadores para los datos por completar.
- **Compleja.** Entregó la recomendación de fibra principal y respaldo satelital, la comparación, el respaldo eléctrico y los pasos de implementación. CloudWatch registró `partial: false`. Las cifras de autonomía, consumo y tarifas que produjo el modelo incluyen supuestos e inconsistencias internas, por lo que esta salida verifica la integridad de la respuesta y el enrutamiento.

| Hora de Lima | ID del router en CloudWatch | Modelo de Bedrock |
|---|---|---|
| 17:07:54 | `9312a76e-5827-48b0-b8d9-7f1ced66fc1d` | `amazon.nova-lite-v1:0` |
| 17:32:28 | `29b5a842-ce3a-4c3e-974e-8be610b9073f` | `openai.gpt-oss-20b-1:0` |
| 17:32:52 | `15554da7-eb92-49eb-b36e-54e0ea559f0a` | `openai.gpt-oss-120b-1:0` |

[CloudWatch en Ohio](https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#logsV2:log-groups) · [Stack de CloudFormation](https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2#/stacks)

## Ensayo comparativo en Bedrock

Doce casos pareados y doce envíos adicionales con concurrencia de tres, todos completados. Exactitud de ruta equivale a coincidencia con el nivel esperado de la muestra. Los controles de contenido y ROUGE-L miden aspectos distintos de la respuesta.

| Indicador | Adaptativo | Premium fijo |
|---|---:|---:|
| Coincidencias con la ruta esperada | 11/12 | 4/12 |
| Controles de contenido superados | 21/27 | 26/27 |
| ROUGE-L medio | 0,340 | 0,687 |
| Latencia media del router | 655,12 ms | 612,48 ms |
| Inferencia por mil consultas estimada | USD 0,05929 | USD 0,07896 |

El modo adaptativo ahorró **24,91 %** en los pares. Índice de eficiencia del router **39,18/100**. La prueba de carga registró **0,622 respuestas/s** en 19,29 segundos y tres flujos de ejecución Lambda. La latencia media adaptativa por tipo fue 765,56 ms en sencilla, 332,83 ms en generación y 866,97 ms en razonamiento. El dato se limita a esta muestra y a ejecución bajo demanda.

Las 36 generaciones del ensayo sumaron **USD 0,00234023** de inferencia estimada. Con las dos consultas de aceptación nuevas, el total estimado fue **USD 0,00328699**. Lambda, API Gateway y observabilidad se facturan por separado. El presupuesto autorizado fue de USD 0,12 y el desembolso esperado es USD 0 si los créditos siguen vigentes. La factura final queda por conciliar. [Resultados crudos](./Nexo-Proyecto-4-evaluacion-AWS.json) · [Tarifas de Bedrock](https://aws.amazon.com/bedrock/pricing/)

## Checklist de entrega

| N.º | Requisito | Estado y evidencia |
|---|---|---|
| 1 | Caso de uso y cinco KPIs | Mesa de ayuda de telecomunicaciones. Exactitud de ruta, ahorro, latencia por tipo, throughput y costo por mil medidos en el ensayo. |
| 2 | Selección y justificación de tres modelos | Nova Lite, gpt-oss-20b y gpt-oss-120b invocados y visibles en el Site. |
| 3 | Patrón Model Router | Clasificador calibrado, tres niveles, selección por costo y traza. El modo de clasificación independiente devolvió los tres niveles sin generación en Bedrock. |
| 4 | Contenedor y escaneo | Imagen Docker multietapa, UID 1000 y prueba HTTP 200. Después de actualizar BusyBox, Trivy 0.77.0 registró cero hallazgos en su base. Lambda usa paquete ZIP. [Compilación](./Nexo-Proyecto-4-Docker.txt) · [Trivy local](./Nexo-Proyecto-4-Trivy.json) · [Trivy en GitHub Actions](./Nexo-Proyecto-4-Trivy-CI.json) |
| 5 | Orquestación serverless y arranque en frío | API Gateway y Lambda desplegados, con ensayo concurrente bajo demanda. Pendiente la instancia caliente. La cuenta tiene diez ejecuciones concurrentes. AWS recibió la solicitud de cuota de 1.001 en Ohio, ID `91c6a6e9c95d4a71ac389a60bbf95f242v2kTlEw`, estado `CASE_OPENED`, caso abierto en AWS Support. AWS sigue aplicando la cuota de 10 en Ohio. En Virginia y Oregón, la política de control de la cuenta denegó la consulta de cuota de Lambda. Al solicitar la cuota, el plan gratuito mostraba USD 120 de saldo. Más tarde AWS confirmó el cambio autorizado a Paid, conservó USD 120 de crédito y mostró USD 0,00 a pagar y un tope mensual de USD 20 para el proyecto. El 5 de diciembre a las 19:13 de Lima, AWS confirmó el plan Paid activo y USD 140 de crédito disponible. La cuota efectiva de Ohio seguía en 10, frente al valor predeterminado de 1.000. El caso continuaba en revisión y Lambda no tenía concurrencia provisionada. Los tres arranques fríos observados fueron de 399,30 a 432,45 ms. Se verificó localmente el comando de prueba con AWS simulado y cero inferencias. |
| 6 | Arquitectura y diagrama | Diagrama de Site, API Gateway, Lambda, modelos y registros. [Arquitectura AWS](https://nexo-router-lab.renzo-1234.chatgpt.site/files/docs/aws.md) |
| 7 | Pipeline y experimentación | 12 pares completos en Bedrock, con referencias, controles de contenido, latencia y costos. |
| 8 | Serving gestionado | Bedrock verificado, con límite de salida, 12 solicitudes concurrentes y una prueba automatizada de expiración. La corrección se desplegó y se comprobó con una consulta real. |
| 9 | CI/CD | Workflow AWS en `.github/workflows/aws.yml`, con compilación, pruebas, Trivy, despliegue y aceptación. Sintaxis validada con actionlint. El workflow comprueba el contenedor y limita el despliegue a la rama predeterminada. Código publicado en el repositorio privado, con rol OIDC limitado al repositorio y la rama. [Repositorio](https://github.com/a20183707-del/nexo-router-proyecto-4-entrega) · [Ejecución de GitHub Actions](https://github.com/a20183707-del/nexo-router-proyecto-4-entrega/tree/main/entrega/Evidencia). La ejecución final (intento 3) concluyó en éxito. CloudFormation registró `UPDATE_COMPLETE` y las tres clasificaciones de aceptación devolvieron HTTP 200, con cero generaciones de Bedrock. [Aceptación CI/CD](./Nexo-Proyecto-4-CI-AWS.json). |
| 10 | FinOps | Ahorro de inferencia de 24,91 % y ahorro de operación estimado de 23,38 %. Costo total por mil de USD 0,06375 adaptativo frente a USD 0,08321 premium fijo. Ver informe FinOps. |
| 11 | Observabilidad | CloudWatch registró solicitudes, modelos, tokens y salida completa. X-Ray devolvió 43 trazas en la ventana consultada, con `nexo-router-lab` en la muestra. El stack restauró `PassThrough` al cerrar el ensayo. |
| 12 | Documentación final | Expediente AWS, guías del proyecto y resultados crudos. La verificación en Linux de GitHub Actions aprobó 212 pruebas, con 0 fallos y 1 omitida. La prueba HTTP del contenedor también pasó. [Código fuente actualizado](../Codigo/Nexo-Proyecto-4-codigo.zip). |



[Informe de costo total por mil solicitudes](./Nexo-Proyecto-4-FinOps-AWS.md)


## Identificación de la imagen y del código

- La imagen linux/amd64 tiene ID `92bfc896ed20841539a1cff2108e88dea5951638865913bca11b8438611ab066` y arranca como usuario `node`. Respondió HTTP 200 y clasificó una pregunta simple sin llamadas de generación.
- El escaneo Trivy 0.77.0 consultó la base v2 actualizada el 5 de diciembre de 2026 a las 19:07 UTC. El primer escaneo encontró tres hallazgos altos de BusyBox. El escaneo final, con los tres paquetes en `1.37.0-r32`, registró cero hallazgos en Alpine y Node.js.
- SHA-256 del ZIP de código `d01d328d2c662bd46a1d6f95bbf215823587c2c3f7870e98d14ae3c9de72e3e3`. El ZIP corresponde al commit `db1991b6b0e9d3898690e95279f2fc63a259af29`, e incorpora la corrección del tiempo de espera de Lambda.


## Evidencia del despliegue automatizado

GitHub Actions ejecutó el commit `c6f3386b32943fe31ec537e48967091df5eee4a3` desde `main` en el repositorio privado. OIDC autenticó el rol limitado al repositorio y a la rama. La imagen del pipeline, ID `sha256:af58c56ccbb68d395d39bf59afb200ea0f5d758145bf2b1988ba65ea9a704135`, respondió HTTP 200 y el escaneo no registró hallazgos altos ni críticos. AWS activó el paquete `lambda/021e09280fc0d1a2850bc6f5eb4a75f7876324e67eec60c242c1eb970826cc12.zip`. La prueba de aceptación eligió Amazon Nova Lite, OpenAI gpt-oss-20b y OpenAI gpt-oss-120b para los tres niveles. [Ejecución](https://github.com/a20183707-del/nexo-router-proyecto-4-entrega/tree/main/entrega/Evidencia) · [Resultado de aceptación](./Nexo-Proyecto-4-CI-AWS.json)
