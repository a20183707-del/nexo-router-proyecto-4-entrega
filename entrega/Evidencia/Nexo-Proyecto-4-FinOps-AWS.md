# FinOps del Proyecto 4 · Costo total por mil solicitudes

El router adaptativo costaría **USD 0,06375 por 1.000 consultas**, frente a **USD 0,08321** con premium fijo. El ahorro estimado es **23,38 %** para la ruta completa y **24,91 %** para inferencia. La comparación usa 12 preguntas y dos estrategias ejecutadas el 5 de diciembre de 2026 en Ohio. Cada estrategia atendió las mismas preguntas. El escenario reproduce 1.000 solicitudes HTTP equivalentes a los casos medidos, antes de créditos.

| Componente en USD por mil | Adaptativo | Premium fijo |
|---|---:|---:|
| Bedrock, tokens de entrada y salida informados | 0,059291 | 0,078963 |
| Lambda, duración facturable | 0,002788 | 0,002565 |
| Lambda, invocaciones | 0,000200 | 0,000200 |
| API Gateway HTTP | 0,001000 | 0,001000 |
| CloudWatch Logs, ingestión | 0,000468 | 0,000472 |
| CloudWatch Logs, retención de siete días | 0,000007 | 0,000007 |
| **Total con X-Ray en PassThrough** | **0,063754** | **0,083206** |
| **Total con X-Ray activo y una traza por solicitud** | **0,068754** | **0,088206** |

Las 24 generaciones se asociaron a registros Lambda REPORT por flujo de ejecución y orden de eventos en CloudWatch. La duración media facturable fue de **669,08 ms** en adaptativo y **615,50 ms** en premium fijo. Cada ejecución usó **256 MB** y arquitectura **x86_64**. Los tamaños medios estimados de logs fueron **1.006** y **1.014 bytes** por llamada. Se incluyeron el mensaje de decisión, REPORT y una estimación de START y END. La retención se calculó por siete días antes de compresión. [Resultados del ensayo](./Nexo-Proyecto-4-evaluacion-AWS.json) · [Precios de Lambda](https://aws.amazon.com/lambda/pricing/) · [Catálogo HTTP API en Ohio](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/us-east-2/index.json) · [Precios de CloudWatch y X-Ray](https://aws.amazon.com/cloudwatch/pricing/) · [Precios de Bedrock](https://aws.amazon.com/bedrock/pricing/)

El ensayo llamó directamente a Lambda con IAM. El modelo por mil incluye **una solicitud HTTP de API Gateway por consulta** para representar la ruta del Site. Se supone que las solicitudes permanecen en el tramo inicial, que el tráfico de salida queda dentro de la franquicia disponible y que el período no añade exploraciones ni exportaciones de logs. Almacenamiento de artefactos de despliegue y consultas de diagnóstico son cargos de operación separados. X-Ray estuvo activo durante el ensayo y el stack volvió a PassThrough. El escenario de una traza por solicitud añade **USD 0,005 por mil** antes de franquicias.

El router adaptativo pasó **21 de 27** controles de contenido y el premium fijo pasó **26 de 27**. El índice de eficiencia del router, **39,18/100**, conserva su definición original, basada en el ahorro de inferencia y la exactitud de ruta.

## Capacidad provisionada

Una instancia de 256 MB costaría **USD 0,00375 por hora** de capacidad, más invocaciones, ejecución e inferencia. Mantenerla 730 horas costaría aproximadamente **USD 2,74 al mes** solo por capacidad. El impacto por mil solicitudes depende del volumen que se reciba en ese período. La cuenta tiene **10 ejecuciones concurrentes**, todas sin reservar. La API de Service Quotas rechazó una solicitud de 101 porque exige superar su cuota predeterminada de 1.000. El tráfico sigue bajo demanda. [Precios de Lambda](https://aws.amazon.com/lambda/pricing/) · [Configuración y límites](https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html)

## Métricas por modelo en la prueba pareada

| Modelo | Solicitudes | Latencia media del router | Inferencia media por solicitud |
|---|---:|---:|---:|
| Amazon Nova Lite | 4 | 765,56 ms | USD 0,00002274 |
| OpenAI gpt-oss-20b | 5 | 369,59 ms | USD 0,00002934 |
| OpenAI gpt-oss-120b | 15 | 686,73 ms | USD 0,00009476 |

Se completaron las 24 solicitudes analizadas. Los promedios agrupan las dos estrategias y cada modelo atendió una mezcla distinta de consultas. El rendimiento de los modelos para la misma entrada se puede comparar con el JSON pareado.

