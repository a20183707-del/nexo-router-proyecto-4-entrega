# Defensa del proyecto en cinco minutos

Abra [Nexo Router](https://nexo-router-lab.renzo-1234.chatgpt.site) con la cuenta autorizada. Los pasos de presentación utilizan la aplicación y sus expedientes locales.

| Tiempo | Acción en pantalla | Resultado que se puede contrastar |
| --- | --- | --- |
| 0:00–0:45 | Entre por **Entregables → Probar la selección de modelo**. Pulse Definir DNS, Redactar un aviso y Comparar enlaces. | La política selecciona económico, estándar y premium. Abra complejidad y motivos y edite una consulta para volver a clasificarla. |
| 0:45–1:30 | Abra «Ver generaciones reales y costos» y lea el mismo par de respuestas de Ollama. | Muestre modelo, tokens y contenido. En el laboratorio, «Calcular 7 más 4» permite comprobar como ejemplo secundario que algunas operaciones se resuelven con cero llamadas a modelos. |
| 1:30–2:35 | Abra Experimentos, elija el banco ciego de 75 consultas y observe la fila premium de la matriz. | El calibrado acierta 54/75, frente a 36/75. Las degradaciones premium a económico caen de 19 a 4. Aún falla 21 casos, entre ellos cinco extracciones sencillas de textos extensos. |
| 2:35–3:50 | Abra el ensayo de doce pares con Ollama y contraste el caso P08. | El intermedio traduce la confirmación y conserva las 06:10. En la muestra completa se pasa de 10/27 a 15/27 controles, de ROUGE-L 17,72 a 21,39 y de 10/12 a 11/12 rutas acertadas. |
| 3:50–4:35 | Abra el Cost Saving Report y el Routing Efficiency Score contra premium fijo. | Por mil consultas, V4 adaptativa proyectó USD 0,581604 frente a USD 0,632333. El ahorro hipotético fue 8,02 % y el índice 14,75/100. El ensayo usó 24 respuestas nuevas y conserva sus controles de calidad. |
| 4:35–5:00 | Abra Entregables y el visor del ensayo GCP. | Muestre los campos para `acceptance.json` y `logs.json`. Utilice únicamente datos de una corrida propia y explique cómo el visor cruza seis trazas con las solicitudes de la revisión. |

**Si preguntan por concurrencia**, el ensayo V4 aisló el efecto de dos clasificadores con llamadas secuenciales. El registro V3 de Ollama documenta tres modelos residentes y emisiones intercaladas. Los datos de escalado real en GCP dependen de Cloud Run y Monitoring. [Paralelismo V3](experimento-paralelo.md) · [Método V4](experimento-politicas-v4.md) · [Escalado](prueba-escalado.md)

**Si preguntan por el costo efectivo**, el informe usa tokens reales de Ollama y tarifas de catálogo de Vertex. El proyecto separa ese escenario de una factura y del consumo eléctrico del equipo. [Informe FinOps](informe-finops.md) · [Guía de aceptación](ensayo-gcp-v4.md)
