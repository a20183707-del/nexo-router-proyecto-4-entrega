# Modelo semántico compacto del router

La opción **Embeddings semánticos** ejecuta una adaptación local del modelo POTION multilingüe de Minish Lab (Stephan Tulkens y Thomas van Dongen). El modelo original usa vectores estáticos preentrenados. La ficha de sus autores documenta un entrenamiento multilingüe con Tokenlearn sobre C4 y destilación de BGE-M3. Los pesos originales y su ficha se distribuyen bajo licencia MIT. Este directorio incluye el aviso MIT del proyecto Model2Vec. [Ficha y revisión fijada](https://huggingface.co/minishlab/potion-multilingual-128M/tree/73908c3438cf03b6a01bcb9611d62b23d0726f08) · [Model2Vec](https://github.com/MinishLab/model2vec) · [Licencia MIT](LICENSE-MIT.txt)

## Adaptaciones y reproducibilidad

El exportador retiene 7 453 piezas del vocabulario original en alfabeto latino, con énfasis en español e inglés y en los términos operativos de los prototipos. Proyecta los 256 componentes en 48 direcciones principales por SVD sin centrar, cuantiza las direcciones a int8 y las magnitudes en escala logarítmica de 8 bits. El vocabulario y la proyección se definen sin abrir el corpus de evaluación. El módulo de pesos ocupa 541 216 bytes. Los textos de los prototipos se encuentran en prototypes.mjs.

En el navegador, en el Worker o en Node, el router usa segmentación unigrama Viterbi sobre el subconjunto conservado y calcula un vector normalizado por consulta. Para cada clase mide el coseno frente a sus dos prototipos más cercanos y calcula su media. El margen es la diferencia entre las dos mejores clases. La cobertura expresa qué fracción de las palabras analizadas pudo representarse, excluyendo palabras funcionales. Se consideran hasta 96 palabras por consulta. Cuando la coincidencia es suficiente, afecta la ruta. Cuando es incierta, se conserva la clasificación por reglas. El detector de cálculo técnico preserva una operación reconocida.

Las restricciones de memoria justifican la adaptación. Su vocabulario, tokenización, idiomas cubiertos y precisión difieren del modelo original. Los vectores son estáticos y las coincidencias de palabras polisémicas y las negaciones pueden fallar. La salida incluye los tres puntajes, el margen, la cobertura y un indicador de aplicación. No se envía texto a terceros para clasificar. La generación de respuestas tiene sus propios modos y requisitos.

Para reproducir el módulo, descargue model.safetensors y tokenizer.json desde la revisión fijada, instale Python con NumPy y ejecute:

~~~sh
OPENBLAS_NUM_THREADS=1 python core/semantic/prepare.py /ruta/model.safetensors /ruta/tokenizer.json
~~~

El exportador comprueba el SHA-256 de ambos archivos. Los pesos originales tienen la huella 14b5eb39cb4ce5666da8ad1f3dc6be4346e9b2d601c073302fa0a31bf7943397 y el tokenizador 19f1909063da3cfe3bd83a782381f040dccea475f4816de11116444a73e1b6a1.

## Comparación con los bancos históricos

Las siguientes muestras ya se conocían desde V2. Se usó la misma política adaptativa con sus umbrales de origen. Los pesos, prototipos y decisiones de respaldo de V3 quedaron congelados antes de esta comparación. Los porcentajes describen las etiquetas académicas de estos casos.

| Banco y método | Aciertos | Exactitud | Macro-F1 |
|---|---:|---:|---:|
| Histórica V1, reglas, TF-IDF o semántico | 24 de 24 | 100 % | 100 % |
| Adicional V2, reglas | 33 de 48 | 68,75 % | 68,29 % |
| Adicional V2, TF-IDF con reglas | 33 de 48 | 68,75 % | 68,29 % |
| Adicional V2, embeddings con respaldo por reglas | 35 de 48 | 72,92 % | 72,73 % |

En el banco adicional, los embeddings influyeron en la puntuación de 21 consultas y cambiaron seis rutas con respecto a las reglas. Dos aciertos netos adicionales coexistieron con 13 errores. La precisión de las predicciones semánticas fue de 61,90 % para el nivel económico, 81,25 % para el intermedio y 81,82 % para el premium.

| Nivel esperado en los 48 casos | Económico elegido | Intermedio elegido | Premium elegido |
|---|---:|---:|---:|
| Económico | 13 | 1 | 2 |
| Intermedio | 3 | 13 | 0 |
| Premium | 5 | 2 | 9 |

Para reproducir los resultados, ejecute `node core/semantic/evaluate.mjs`. El informe verifica las huellas de ambos bancos e incluye las tres matrices de confusión, la precisión y la exhaustividad por clase, los errores y la evidencia vectorial por consulta. [Resultados desagregados](evaluacion-v3.json)
