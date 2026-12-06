# ANAPURNIS - PLAN DE DESARROLLO

**Fecha:** 05/12/2026  
**Estado:** Plan funcional aprobado como hoja de ruta; implementación pendiente.  
**Regla de trabajo:** avanzar paso a paso, analizar el código y el esquema real, explicar cambios y esperar aprobación antes de modificar la aplicación.

## OBJETIVO PRINCIPAL

ANAPURNIS gestiona el presupuesto familiar mediante la tabla `carpetas`, con una carpeta por categoría. Una vez al mes, cuando Ana y Marcos cobran las nóminas, distribuyen **manualmente** el dinero disponible entre las carpetas, incluida **AHORRO**. Todo el dinero de la cuenta bancaria incluida en el sistema debe quedar asignado a alguna carpeta.

La nueva tabla de **movimientos bancarios oficiales** será la fuente contable para calcular los gastos reales y actualizar las carpetas. Los gastos introducidos en el móvil desde **NUEVO GASTO** sirven como anotaciones anticipadas y como ayuda para clasificar los movimientos bancarios, sin contabilizarlos dos veces.

**Objetivo de conciliación:**

> Saldo bancario real = suma de `cash` de todas las carpetas

La comparación debe hacerse para la misma cuenta y fecha de corte, con saldo inicial y movimientos completos. Si hay diferencias, se muestran y se investigan: nunca se ocultan con ajustes automáticos.

## PRINCIPIOS INNEGOCIABLES

1. La tabla `carpetas` y sus presupuestos mensuales siguen siendo el centro de ANAPURNIS.
2. Los presupuestos se asignan manualmente después de cobrar las nóminas; la app no decide el reparto.
3. El reparto entre carpetas redistribuye dinero existente: no crea ni destruye saldo bancario.
4. Un ingreso o gasto bancario real modifica el dinero total disponible una sola vez.
5. Los movimientos oficiales, no los apuntes manuales provisionales, alimentarán el cálculo contable definitivo de las carpetas.
6. Se conservarán los históricos, los gastos manuales y las funciones actuales durante la transición.
7. No se crearán tablas ni columnas ni se ejecutarán migraciones sin revisar antes el esquema real de Supabase y aprobar el diseño.
8. Toda diferencia entre banco y carpetas deberá ser visible y explicable.

---

## FASE 1. ANÁLISIS Y PROTECCIÓN

**Objetivo:** entender el estado actual y evitar pérdidas de información.

### Pasos
1. Revisar en Supabase las tablas reales (`gastos`, `carpetas` y cualquier otra relacionada): columnas, tipos, claves, restricciones, relaciones y permisos.
2. Revisar el funcionamiento de `app/admin/Carpetas/AdminCarpetas.tsx`, `app/admin/AdminImportar.tsx`, `components/IntroducirGasto.tsx`, los dashboards y las categorías.
3. Documentar qué consultas y cálculos utilizan hoy `gastos` y `carpetas`, incluidos `in_amount`, `out_amount`, `cash` y el saldo bancario guardado en `localStorage`.
4. Hacer una copia de seguridad verificable de Supabase y del código; comprobar que puede restaurarse.
5. Crear una rama de desarrollo en GitHub y probar sin afectar a la versión publicada.
6. Identificar limitaciones actuales y riesgos de duplicación, importación parcial, edición y recalculado.

**Entregable:** inventario técnico, copia de seguridad y entorno seguro.  
**Criterio de cierre:** esquema y dependencias revisados; ninguna modificación en producción.

## FASE 2. DEFINIR EL MODELO FINANCIERO DE CARPETAS

**Objetivo:** cerrar las reglas de negocio antes de programar.

### Pasos
1. Elegir la cuenta bancaria y la fecha de inicio de la conciliación.
2. Registrar el saldo bancario inicial y cómo se distribuye entre las carpetas en esa fecha.
3. Definir el ciclo mensual: nóminas, reparto manual, gastos, saldo acumulado y paso al mes siguiente.
4. Confirmar la semántica de `in_amount`, `out_amount` y `cash`, incluyendo signos y cómo representar los movimientos internos.
5. Separar claramente **ingresos reales del banco** de **asignaciones presupuestarias** para no sumar las nóminas dos veces.
6. Definir el tratamiento de ingresos extraordinarios, devoluciones, retiradas de efectivo, transferencias a otras cuentas y gastos sin clasificar.
7. Definir cómo se corrigen errores y cómo se recalculan meses anteriores sin perder el histórico.
8. Definir qué significa que un mes esté conciliado y cuándo se puede cerrar.

**Entregable:** reglas financieras aprobadas y ejemplos comprobados.  
**Criterio de cierre:** el saldo inicial y cualquier operación prevista tienen un efecto contable definido.

## FASE 3. DISEÑAR LA BASE DE MOVIMIENTOS OFICIALES

**Objetivo:** definir la fuente de verdad bancaria sin alterar los datos actuales.

### Pasos
1. Diseñar la nueva tabla de movimientos oficiales: identidad del movimiento, fecha de operación/valor, concepto, referencia, importe, saldo bancario, categoría, subcategoría, descripción y estado de revisión, según permita el esquema aprobado.
2. Definir cómo distinguir un movimiento oficial de un gasto manual y cómo relacionarlos.
3. Definir restricciones para evitar duplicados, conservando movimientos legítimos iguales en fecha e importe.
4. Diseñar el almacenamiento de reglas recurrentes y su activación/desactivación.
5. Decidir cómo conservar trazabilidad de importaciones, cambios y conciliaciones.
6. Evaluar si Supabase cubre las necesidades; no añadir otra base de datos sin una razón concreta.
7. Revisar permisos, acceso y seguridad antes de crear o migrar datos.
8. Aprobar un plan de creación y migración reversible, con pruebas en entorno de desarrollo.

**Entregable:** modelo de datos y plan de implementación aprobados.  
**Criterio de cierre:** se conoce exactamente dónde vive cada dato y quién lo modifica.

## FASE 4. CONCILIACIÓN DE GASTOS MANUALES Y DETECCIÓN DE DUPLICADOS

**Objetivo:** vincular los apuntes del móvil con el banco sin contabilizarlos dos veces.

### Pasos
1. Establecer criterios de coincidencia entre banco y gasto manual: importe, fecha con tolerancia definida, descripción y otros identificadores disponibles.
2. Establecer criterios independientes para reconocer movimientos bancarios ya oficiales.
3. Detectar posibles duplicados dentro del mismo Excel y entre distintas importaciones.
4. No declarar duplicado un movimiento solo por compartir fecha e importe.
5. Permitir seleccionar un gasto manual existente y vincularlo con el movimiento bancario correspondiente.
6. Conservar el apunte manual y su información útil, sin crear un segundo gasto contable.
7. Resolver los casos con varios candidatos mediante revisión del usuario.
8. Registrar qué movimiento quedó conciliado y con qué apunte.

**Entregable:** reglas de coincidencia, conciliación y duplicados probadas.  
**Criterio de cierre:** importar dos veces el mismo extracto no duplica los gastos oficiales.

## FASE 5. REGLAS RECURRENTES DE CLASIFICACIÓN

**Objetivo:** proponer categorías automáticamente, sin perder el control manual.

### Pasos
1. Definir una regla por patrón de concepto bancario y, cuando proceda, otras condiciones.
2. Asociar categoría, subcategoría y descripción propuestas.
3. Permitir crear, editar, activar y desactivar reglas desde administración.
4. Aplicar las reglas al importar, sin modificar el original bancario.
5. Si coinciden varias reglas, mostrar las propuestas para elegir.
6. Si coincide un gasto manual y una regla, mostrar ambas opciones y permitir seleccionar una.
7. Permitir editar siempre categoría, subcategoría y descripción antes del guardado.

**Entregable:** catálogo de reglas y motor de propuestas.  
**Criterio de cierre:** las reglas ayudan a clasificar, pero no producen guardados ambiguos.

## FASE 6. NUEVA PANTALLA DE IMPORTACIÓN BANCARIA EN PC

**Objetivo:** revisar todos los movimientos del Excel antes de incorporarlos a la base oficial.

### Pasos
1. Aprovechar la pantalla existente `app/admin/AdminImportar.tsx` para cargar el Excel bancario.
2. Mostrar fecha, concepto, importe, saldo y datos de clasificación propuestos.
3. Aplicar los estados acordados:
   - **Verde:** solo coincide con una regla recurrente; campos prerrellenados.
   - **Amarillo:** coincide con un gasto manual; propuesta editable.
   - **Amarillo con doble coincidencia:** manual y recurrente; mostrar ambas y botones **Usar manual** / **Usar recurrente**.
   - **Naranja:** sin coincidencia; permitir clasificar desde cero.
   - **Rojo:** duplicado confirmado en la base oficial; excluir del guardado.
4. Dar prioridad al estado de duplicado confirmado sobre las demás coincidencias.
5. Permitir editar **categoría, subcategoría y descripción en todos los casos** antes de guardar, sin convertir un duplicado en un nuevo gasto por error.
6. Validar los datos obligatorios y resolver las coincidencias ambiguas.
7. Añadir resumen de movimientos válidos, pendientes, duplicados y errores.
8. Incorporar un botón general **GUARDAR GASTOS**, que vuelva a verificar duplicados y guarde solo los movimientos válidos, mostrando el resultado.
9. Mantener exportación y funcionalidades actuales que no entren en conflicto con el nuevo diseño.

**Entregable:** importador revisable y guardado conjunto seguro.  
**Criterio de cierre:** ningún movimiento oficial se guarda sin revisión suficiente ni se duplica.

## FASE 7. ACTUALIZACIÓN DE CARPETAS DESDE MOVIMIENTOS OFICIALES

**Objetivo:** convertir los movimientos bancarios clasificados en gastos reales por carpeta.

### Pasos
1. Sustituir progresivamente la lectura contable de `gastos` por la nueva fuente oficial en `AdminCarpetas.tsx`, sin eliminar la funcionalidad manual.
2. Calcular `out_amount` por categoría y mes usando exclusivamente los movimientos oficiales pertinentes.
3. Calcular `cash` a partir del saldo de apertura de cada carpeta, el reparto aprobado y los movimientos reales asignados, evitando doble contabilización.
4. Mantener los presupuestos `in_amount` como decisiones manuales.
5. Registrar correctamente traspasos internos entre carpetas, cuya suma neta debe ser cero.
6. Definir el tratamiento temporal de movimientos bancarios pendientes de clasificar, sin perderlos del saldo total.
7. Garantizar que una corrección de categoría o un gasto importado posteriormente actualice el mes afectado y los saldos posteriores cuando corresponda.
8. Conservar gráficos, histórico, presupuesto del mes siguiente y resto de funciones de Carpetas.

**Entregable:** carpetas calculadas desde movimientos oficiales.  
**Criterio de cierre:** cada operación bancaria afecta exactamente una vez al saldo total y a la distribución por carpetas.

## FASE 8. CUADRE BANCARIO Y CIERRE MENSUAL

**Objetivo:** comprobar que todo el dinero del banco está representado en las carpetas.

### Pasos
1. Obtener el saldo bancario de referencia del extracto o de un dato validado, con su fecha y cuenta.
2. Mostrar la suma de `cash` de todas las carpetas para esa misma fecha.
3. Mostrar la diferencia: **saldo banco - suma de carpetas**.
4. Identificar causas de diferencias: movimientos ausentes, pendientes, duplicados, periodos incompletos, ingresos no repartidos o errores de saldo inicial.
5. No corregir diferencias con ajustes automáticos invisibles.
6. Permitir revisar y resolver diferencias de forma trazable.
7. Definir comprobaciones de apertura y cierre de mes, arrastre de saldos y reparto de las nuevas nóminas.
8. Mostrar claramente cuándo un mes está conciliado y cuándo sigue pendiente.

**Entregable:** panel de conciliación y procedimiento de cierre mensual.  
**Criterio de cierre:** diferencia cero para el periodo conciliado o diferencias documentadas y visibles.

## FASE 9. PRUEBAS, PUBLICACIÓN Y DOCUMENTACIÓN

**Objetivo:** validar el sistema completo y desplegarlo sin romper la aplicación actual.

### Pasos
1. Probar con copias de datos y el Excel de movimientos del 05/12/2026.
2. Comprobar coincidencias recurrentes, manuales, dobles, desconocidas y duplicados.
3. Comprobar movimientos legítimos repetidos con la misma fecha e importe.
4. Reimportar el mismo Excel y verificar que no se generan duplicados.
5. Comprobar ingresos, nóminas, devoluciones, transferencias, efectivo y movimientos pendientes.
6. Verificar el reparto manual de todas las nóminas, incluida AHORRO, sin duplicar ingresos.
7. Verificar `IN`, `OUT` y `CASH` en cada carpeta, histórico y cierre de varios meses consecutivos.
8. Verificar el cuadre banco-carpetas y la explicación de cualquier diferencia.
9. Probar las pantallas móviles, dashboards, edición, exportación y funciones existentes.
10. Revisar autenticación y permisos antes de publicar; sustituir el mecanismo de contraseña incrustada por una solución segura.
11. Actualizar `ARQUITECTURA.md` e `IMPORTACION_BANCARIA.md`; regenerar `CODIGO_APP.txt` tras cambios reales.
12. Revisar GitHub, desplegar mediante Vercel y verificar la versión publicada.

**Entregable:** sistema probado, publicado y documentado.  
**Criterio de cierre:** saldos conciliados, históricos conservados y funcionamiento anterior verificado.

---

## DECISIONES CONFIRMADAS

- Las carpetas son el objetivo central de ANAPURNIS.
- Ana y Marcos distribuyen **manualmente**, una vez al mes al cobrar las nóminas, el dinero entre todas las carpetas, incluida AHORRO.
- Todo el saldo de la cuenta contemplada debe estar asignado a alguna carpeta.
- Los gastos manuales son los introducidos desde el móvil en **NUEVO GASTO**.
- Los movimientos bancarios oficiales serán la fuente contable definitiva.
- Se conservarán los estados verde, amarillo, naranja y rojo y la edición previa al guardado.
- Los duplicados oficiales se excluyen; las coincidencias manuales se concilian sin duplicar.
- No se modifica el código sin análisis y aprobación previa.

## DECISIONES PENDIENTES

- Fecha y saldo bancario inicial, y reparto inicial por carpeta.
- Semántica exacta de IN/OUT y representación de traspasos internos.
- Tratamiento de ingresos extraordinarios, efectivo, otras cuentas y movimientos sin clasificar.
- Esquema real de Supabase y nombre/columnas de las nuevas tablas.
- Identificación exacta de movimientos y criterios de coincidencia/duplicado.
- Política de recalculado histórico y cierre mensual.
- Origen y fecha del saldo bancario mostrado en la aplicación.
- Seguridad y permisos definitivos.

## FORMA DE TRABAJAR

Para cada fase:
1. Revisar documentación y código real.
2. Solicitar solo los datos que falten.
3. Proponer un diseño concreto y sus consecuencias.
4. Esperar aprobación de Marcos antes de generar o aplicar cambios.
5. Implementar en entorno seguro, probar y documentar.
6. Pasar a la fase siguiente únicamente cuando la anterior esté validada.

**PRÓXIMO PASO:** Fase 1, paso 1: revisar el esquema real de Supabase y documentar la estructura actual de `gastos` y `carpetas`.
