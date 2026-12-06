# Proyecto 4 · Nexo Router en AWS

**Nexo ya responde en AWS y elige entre tres modelos.** Una pregunta sencilla puede ir a un modelo económico. Una tarea más difícil puede ir a un modelo más potente. El objetivo es gastar menos sin perder más calidad de la necesaria. [Abrir el laboratorio](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio)

## Qué se probó en el laboratorio

| Pregunta | Ruta y modelo | Qué apareció en pantalla |
|---|---|---|
| ¿Qué es la latencia de un enlace? | Económica · Amazon Nova Lite | Una explicación breve de la latencia en milisegundos. |
| Redacta un aviso breve a los usuarios por el mantenimiento de un enlace. | Estándar · OpenAI gpt-oss-20b | Un aviso con horario, impacto y datos que el operador puede completar. |
| Compara fibra y satélite para conectar una posta rural con presupuesto limitado y tres días de autonomía eléctrica. Justifica la decisión y propone un respaldo. | Premium · OpenAI gpt-oss-120b | Una comparación, una recomendación de fibra con respaldo satelital y pasos de implementación. La respuesta llegó completa. |

El clasificador de Nexo eligió el nivel en las tres pruebas. Amazon Bedrock ejecutó el modelo elegido y las respuestas se vieron en el Site. La prueba compleja verificó que la respuesta llegara completa. Las cifras de su ejemplo tenían supuestos e inconsistencias y requieren validación antes de usarlas en un diseño real. [Registros y resultados de las tres pruebas](./Nexo-Proyecto-4-AWS-Anexo.md#pruebas-en-el-site)

**Última verificación.** Tras actualizar el backend, repetimos la pregunta compleja. Nexo eligió **Premium** y **OpenAI gpt-oss-120b** devolvió una respuesta completa en el Site. La respuesta propuso fibra con respaldo 4G/LTE y señaló la necesidad de verificar cobertura. CloudWatch registró una generación, 8,54 segundos y **USD 0,000763** de inferencia estimada. [Evidencia de la última verificación](./Nexo-Proyecto-4-AWS-Anexo.md#verificación-posterior-a-la-corrección-del-tiempo-de-espera)

## Cuánto se ahorró

Con las mismas 12 preguntas, Nexo eligió el nivel esperado en **11 de 12**. Proyectando esos resultados a 1.000 consultas, usar el router costaría **USD 0,064** y enviar todas al modelo premium costaría **USD 0,083**. El ahorro de operación estimado es **23,38 %**. En la prueba de contenido, Nexo pasó **21 de 27** controles y el premium fijo pasó **26 de 27**. El ahorro vino acompañado de una diferencia de calidad en esta muestra. [Cálculo de costos](./Nexo-Proyecto-4-FinOps-AWS.md) · [Resultados por pregunta](./Nexo-Proyecto-4-evaluacion-AWS.json)

## Qué pide el ejercicio y qué falta

| Parte | Estado |
|---|---|
| Caso de uso, tres modelos y selección automática | Probados en el laboratorio con consultas de tres niveles. El clasificador semántico calibrado y las reglas del router cubren el punto 7. [Enunciado](https://github.com/arojaspa76/Repo-Diseno-Infraestructura-Escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md#L164-L174) |
| Arquitectura y despliegue | Site conectado a API Gateway, Lambda y Bedrock. El enunciado admite AWS. |
| Comparación de costos, calidad y carga | 12 preguntas comparadas por pares y 12 envíos adicionales con hasta tres solicitudes simultáneas. |
| Contenedor, pruebas automáticas y seguimiento | Docker probado, escaneo de la imagen completado, GitHub Actions con 213 pruebas aprobadas y solicitudes registradas en CloudWatch. |
| Una instancia de Lambda lista de antemano | **Pendiente.** Nexo atiende bajo demanda. AWS mantiene la cuota regional en 10 y la solicitud de aumento está en revisión. |
| Tiempo de espera de Bedrock | Corrección desplegada. Una prueba automatizada simuló la demora y verificó que Nexo devuelve el error antes del corte de Lambda. En AWS se volvió a probar una respuesta real completa. |

Una instancia lista de antemano reduce la demora inicial al recibir tráfico después de un período sin uso. Está en la línea 142 del ejercicio y corresponde a una prueba de infraestructura. [Enunciado y línea 142](https://github.com/arojaspa76/repo-diseno-infraestructura-escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md#L139-L143) · [Checklist técnico completo](./Nexo-Proyecto-4-AWS-Anexo.md#checklist-de-entrega)
