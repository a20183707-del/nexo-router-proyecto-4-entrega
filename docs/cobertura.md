# Cobertura histórica de V2 · Proyecto 4

Esta página conserva la evaluación previa. La [matriz V3](matriz-entregables.md) contiene las mediciones y el estado de entrega vigentes.

El archivo del curso identifica el router multimodelo como proyecto 4. El encabezado de su tabla de evaluación dice «Proyecto 5». La implementación sigue los doce componentes del enunciado de router. [Fuente del curso](https://github.com/arojaspa76/repo-diseno-infraestructura-escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md)

| Requisito | Qué se entrega en V2 | Comprobación adicional para producción |
| --- | --- | --- |
| 1. Caso y KPIs | Mesa de ayuda, clases de tarea, acierto, ahorro, latencia por tipo, rendimiento y costo por mil. | Etiquetado por expertos, mezcla y objetivos de servicio propios del negocio. |
| 2. Modelos | Tres niveles, tabla histórica, modos de navegador con CPU y GPU, Ollama y catálogo de modelos gestionados. | CPU/WASM económica en Chrome y Node e intermedia en Node. [Ollama real](evidencia/inferencia-ollama-real.json) en tres niveles. Pendientes premium CPU/WASM, WebGPU y Vertex. |
| 3. Patrones | Model Router, reglas explicables, ajustes de umbrales y comparación con niveles fijos. | Calibración sobre un conjunto nuevo e independiente. |
| 4. Docker | Construcción multi-stage, ejecución como usuario sin privilegios y Trivy en el flujo CI. | Evidencia de imagen, digest y escaneo en un runner con Docker. |
| 5. Serverless | Worker en Sites y configuración reproducible de Cloud Run con mínimo, máximo y concurrencia. | Curvas de réplicas, P95 y cuotas del despliegue real en GCP. |
| 6. Arquitectura | Diagrama de componentes y separación de los modos del navegador, Node y proveedor. | Diseño regional de recuperación y simulacro. Multinube es opcional en el enunciado. |
| 7. Pipeline | Clasificación, selección, ejecución, cálculo local trazable, respuesta y evaluación antes/después. | Revisión ciega de calidad generativa con respuestas reales. |
| 8. Serving | TF-IDF local y experimento opcional de embeddings, pruebas concurrentes, límites y timeouts. | Ejecutar el ensayo de Vertex y documentar inferencia simultánea con modelos reales. |
| 9. CI/CD | Pruebas, escaneo, construcción y publicación por digest, WIF y revisión privada de Cloud Run. | Registro de ejecución de Actions en la cuenta del alumno. |
| 10. FinOps | Calculadora de mezcla de carga, costos marginales, referencia premium, ahorro, CSV e informe Word. | Conciliación con consumo y facturas, costo de equipo y electricidad para inferencia local. |
| 11. Observabilidad | Registros estructurados y resultados del benchmark y la carga HTTP. | Retención, panel y alertas bajo tráfico real. |
| 12. Documentación | Guías, informe del proyecto, FinOps, evaluación reproducible y guion de defensa. | Incorporar firmas de revisión humana y evidencias de operación cuando estén disponibles. |

[Informe del proyecto](informe-proyecto.md) · [Matriz con ubicación de evidencias](matriz-entregables.md)
