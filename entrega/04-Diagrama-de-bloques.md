# Diagrama de bloques de Nexo Router

```mermaid
flowchart LR
    Site["Site de Nexo"] -->|Consulta| API["Amazon API Gateway"]
    API --> Router["AWS Lambda<br/>Clasificador semántico y selector"]
    subgraph Bedrock["Amazon Bedrock"]
        Eco["Económico<br/>Amazon Nova Lite"]
        Est["Estándar<br/>OpenAI gpt-oss-20b"]
        Pre["Premium<br/>OpenAI gpt-oss-120b"]
    end
    Router -->|Consulta simple| Eco
    Router -->|Tarea generativa| Est
    Router -->|Razonamiento complejo| Pre
    Bedrock -->|Devuelve la respuesta a Lambda y API Gateway| Site
    Router --> CW["Amazon CloudWatch<br/>Ruta, modelo, latencia y costo"]
```

El Site envía la consulta a API Gateway. Lambda clasifica la pregunta y selecciona un modelo de Bedrock. El modelo devuelve su respuesta a través de Lambda y API Gateway. El Site muestra el texto, el nivel elegido, el nombre del modelo y el costo estimado. CloudWatch registra la decisión y la ejecución para que se puedan comprobar después.
