# ANAPURNIS - IMPORTACIÓN BANCARIA INTELIGENTE

Fecha: 05/12/2026
Estado: Diseño funcional en curso. Sin implementar.

## 1. OBJETIVO

Modificar la importación bancaria actual de ANAPURNIS.

El usuario cargará un Excel bancario desde la
versión PC, en el panel de administración.

La aplicación analizará los movimientos y
propondrá automáticamente su clasificación.

## 2. FUENTES DE INFORMACIÓN

Se utilizarán tres fuentes:

1. Reglas recurrentes.
2. Gastos manuales introducidos desde el móvil.
3. Gastos existentes en la base de datos oficial.

CONFIRMADO:
Los gastos manuales son los que Ana y Marcos
introducen desde la pantalla NUEVO GASTO.

## 3. CLASIFICACIÓN POR COLORES

VERDE:
Coincidencia únicamente con regla recurrente.
Rellenar categoría, subcategoría y descripción.

AMARILLO:
Coincidencia con gasto manual.
Mostrar los datos correspondientes y permitir
su modificación.

AMARILLO CON DOBLE COINCIDENCIA:
Coincidencia con gasto manual y regla recurrente.
Mostrar ambas propuestas y dos botones:
- Usar manual
- Usar recurrente

NARANJA:
Sin coincidencias.
Permitir introducir los datos manualmente.

ROJO:
Movimiento duplicado que ya existe en la
base de datos oficial.
Excluirlo del guardado.

## 4. EDICIÓN

Todos los movimientos permitirán editar:

- Categoría
- Subcategoría
- Descripción

La edición se realizará antes de guardar.

Elegir una propuesta no modificará los
datos originales de la regla o gasto manual.

## 5. GUARDADO

Existirá un botón general:

GUARDAR GASTOS

Antes de guardar:

1. Validar categoría y subcategoría.
2. Resolver coincidencias ambiguas.
3. Excluir duplicados.
4. Comprobar nuevamente la base de datos.
5. Guardar los movimientos válidos.
6. Mostrar un resumen de resultados.

## 6. DUPLICADOS

Los duplicados tendrán prioridad sobre
las demás coincidencias.

No se considerarán duplicados únicamente
por compartir fecha e importe.

Se comprobarán también posibles duplicados
dentro del Excel.

Los criterios exactos están pendientes
de definir.

## 7. ARCHIVOS RELACIONADOS

Principal:
app/admin/AdminImportar.tsx

Relacionados:
lib/categorias.ts
app/admin/page.tsx
app/admin/Carpetas/AdminCarpetas.tsx

## 8. DECISIONES PENDIENTES

- Definir dónde almacenar las reglas recurrentes.
- Definir cómo identificar gastos manuales.
- Definir los criterios de coincidencia.
- Definir los criterios exactos de duplicados.
- Determinar cómo conciliar gastos manuales
  ya guardados sin volver a insertarlos.
- Revisar el esquema real de Supabase.
- Confirmar el diseño definitivo de la pantalla.

## 9. ESTADO DEL DESARROLLO

Todavía no se ha modificado el código.

Antes de implementar se revisarán las
dependencias y el esquema de la base de datos.

No realizar modificaciones sin aprobación.
