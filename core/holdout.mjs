// Corpus definido antes de medir la v2. Las etiquetas expresan el nivel requerido
// por la tarea y constituyen criterios de diseño pendientes de revisión independiente.
export const HOLDOUT_VERSION = 'telecom-general-es-v2-holdout-1';
export const DEFINED_ON = '2026-11-24';
const tiers = { simple: 'economy', generation: 'standard', reasoning: 'premium' };
const set = [
  ['H01', 'simple', 'telecom', '¿Qué quiere decir PoE en la etiqueta de este switch?'],
  ['H02', 'simple', 'general', '¿Cuál es la capital de Uruguay?'],
  ['H03', 'simple', 'telecom', '¿En qué unidades se expresa habitualmente la potencia recibida de un módem LTE?'],
  ['H04', 'simple', 'general', 'Define el término «costo de oportunidad» en una oración.'],
  ['H05', 'simple', 'telecom', '¿Para qué sirve el conector RJ45 del punto de acceso?'],
  ['H06', 'simple', 'general', 'En la frase «mañana voy a analizar la situación», ¿cuál es el verbo en infinitivo?'],
  ['H07', 'simple', 'telecom', '¿El RJ11 y el RJ45 son el mismo conector? Responde sí o no.'],
  ['H08', 'simple', 'general', '¿Cuántos días tiene septiembre?'],
  ['H09', 'simple', 'telecom', '¿Qué es un prefijo de red?'],
  ['H10', 'simple', 'general', '¿Qué moneda se usa en Japón?'],
  ['H11', 'simple', 'telecom', '¿Cuál es el nombre completo de la sigla NOC?'],
  ['H12', 'simple', 'general', 'En la lista rojo, azul, verde, indica el último elemento.'],
  ['H13', 'simple', 'telecom', '¿Un cable de fibra transporta pulsos de luz?'],
  ['H14', 'simple', 'general', 'De este código de orden «OC-4025», dime solo los cuatro dígitos.'],
  ['H15', 'simple', 'telecom', '¿Cuántos bits forman un byte?'],
  ['H16', 'simple', 'general', '¿A qué hora abre el aula según este aviso: «El aula abre a las 08:15»?'],
  ['H17', 'generation', 'telecom', 'Elabora un mensaje de dos líneas para avisar que ya se restableció Internet en la sede norte.'],
  ['H18', 'generation', 'general', 'Pasa esta frase del singular al plural: la estudiante revisó su entrega.'],
  ['H19', 'generation', 'telecom', 'Escribe una plantilla de ficha de inventario para un router de sucursal.'],
  ['H20', 'generation', 'general', 'Dame cuatro nombres cortos para un club universitario de lectura.'],
  ['H21', 'generation', 'telecom', 'Ordena estos datos en una tabla con dos columnas, sede y estado: Cusco activo, Puno en revisión, Piura activo.'],
  ['H22', 'generation', 'general', 'Redacta un párrafo para agradecer a un equipo de voluntarios por organizar una feria.'],
  ['H23', 'generation', 'telecom', 'Reformula para usuarios sin experiencia el aviso «se agotó el pool DHCP».'],
  ['H24', 'generation', 'general', 'Traduce este mensaje al portugués: la inscripción termina el próximo miércoles.'],
  ['H25', 'generation', 'telecom', 'Crea un formato en blanco para registrar incidentes de telefonía y su hora de atención.'],
  ['H26', 'generation', 'general', 'Resume en una frase: el comité aprobó la iniciativa, fijó el plazo en junio y asignó la coordinación a Lucía.'],
  ['H27', 'generation', 'telecom', 'Convierte a una lista para el técnico: limpiar las bandejas, verificar las etiquetas y tomar una foto al terminar.'],
  ['H28', 'generation', 'general', 'Reescribe sin abreviaturas: favor enviar el doc. a la of. de adm.'],
  ['H29', 'generation', 'telecom', 'Escribe un asunto de correo, máximo ocho palabras, para comunicar una visita técnica a la estación de Huánuco.'],
  ['H30', 'generation', 'general', 'Dale un tono más formal a este texto: oye, pásame el acta cuando puedas.'],
  ['H31', 'generation', 'telecom', 'Genera una descripción corta para el campo «código de circuito» del formulario.'],
  ['H32', 'generation', 'general', 'Redacta un correo breve cuyo asunto sea «Comparar proveedores» para invitar a una reunión el martes.'],
  ['H33', 'reasoning', 'telecom', 'Dos sedes tienen igual caudal contratado, pero una solo se degrada cuando llueve. Propón dos causas distinguibles y cómo descartar cada una sin interrumpir el servicio.'],
  ['H34', 'reasoning', 'general', 'Tenemos ocho horas y tres actividades que compiten por la misma persona. Prioriza según impacto y dependencia, y explica cuándo cambiarías el orden.'],
  ['H35', 'reasoning', 'telecom', 'Un hospital tiene dos enlaces del mismo operador que recorren la misma avenida. Evalúa qué fallos seguirían afectando a ambos y qué cambio reduciría más ese riesgo.'],
  ['H36', 'reasoning', 'general', 'Una tienda observa mayor ingreso y menor margen después de lanzar un descuento. Plantea explicaciones alternativas y los datos que permitirían diferenciarlas.'],
  ['H37', 'reasoning', 'telecom', 'Necesito enviar 12 GB en 20 minutos. Tenemos 100 Mbps con rendimiento útil del 70 %. ¿Alcanza? Muestra supuestos y margen.'],
  ['H38', 'reasoning', 'general', 'Dos créditos tienen la misma tasa nominal pero comisiones y calendarios distintos. Explica cómo elegirías el de menor costo sin fijarte solo en la cuota.'],
  ['H39', 'reasoning', 'telecom', 'En horas punta aumenta el retardo, pero la interfaz del router sigue por debajo de 50 %. Diseña una prueba que distinga colas, radio y ruta externa.'],
  ['H40', 'reasoning', 'general', 'Una encuesta tiene 60 % de aceptación con muestra autoseleccionada. ¿Basta para decidir una política? Justifica y propone cómo reducir el sesgo.'],
  ['H41', 'reasoning', 'telecom', 'Compara instalar una batería mayor con añadir un segundo alimentador para una celda aislada. Considera fallos comunes y plazo de reposición.'],
  ['H42', 'reasoning', 'general', 'Hay presupuesto para una sola capacitación. Recomienda entre dos cursos con distintas tasas de aprobación y distinta dificultad; indica qué información falta.'],
  ['H43', 'reasoning', 'telecom', 'Si el retardo unidireccional subió 8 ms pero el tiempo de ida y vuelta bajó, ¿son compatibles ambas mediciones? Razona sobre sincronización y asimetría.'],
  ['H44', 'reasoning', 'general', 'Un proyecto pasa de cuatro a seis integrantes sin aumentar entregas. Identifica hipótesis rivales y define una métrica para discriminarlas.'],
  ['H45', 'reasoning', 'telecom', '¿Podemos reemplazar una fibra dañada por satélite sin degradar una sesión interactiva? Compara los efectos de la latencia, del caudal y de una eventual congestión.'],
  ['H46', 'reasoning', 'general', 'Una prueba detecta 90 % de casos y da 5 % de falsos positivos. Si la prevalencia es 1 %, calcula la probabilidad posterior y explica el resultado.'],
  ['H47', 'reasoning', 'telecom', 'El proveedor promete recuperar antes que con el enlace actual, sin explicar el trayecto del respaldo. ¿Qué evidencia pedirías para decidir si el cambio reduce la indisponibilidad?'],
  ['H48', 'reasoning', 'general', 'Alguien afirma que subir el precio causó la caída de pedidos porque ocurrió antes. Esboza una comparación que separe ese efecto de la estacionalidad.']
];
export const HOLDOUT = Object.freeze(set.map(([id, queryType, domain, prompt]) =>
  Object.freeze({ id, queryType, domain, prompt, expectedTier: tiers[queryType] })
));
