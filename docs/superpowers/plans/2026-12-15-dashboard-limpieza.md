# Dashboard de limpieza

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar el estado de cada sala en una línea de tiempo y compartir esas marcas entre teléfonos sin salir del ahorro de batería.

**Architecture:** El color se calcula en una función pura. Las marcas viven en el archivo local (versión 2) y, si hay `VITE_SYNC_URL`, se fusionan con un servicio HTTP. En Android un trabajo diferido con red sube las pendientes; no hay alarma nueva.

**Tech Stack:** React, Vite, TypeScript, Vitest, Capacitor, WorkManager, Node HTTP, Postgres opcional.

## Global Constraints

- La marca se pone solo en Inicio. El Dashboard no la cambia.
- Verde gana sobre el reloj. Gris antes de Comienzo Película. Azul hasta Finish. Rojo después. «Ayuda» si el Start de la siguiente ya llegó.
- El encabezado cuenta salas en Ayuda.
- No se muestra la hora de la limpieza. Inicio dice «Limpia».
- No se pide salir del ahorro de batería ni se crea una alarma para sincronizar.
- Sin `VITE_SYNC_URL` no hay pastilla de sincronización.
- La clave se trata como pública. Máximo 100 marcas, 3 fechas y 30 peticiones por minuto.
- Se borran marcas con fecha operativa anterior en más de siete días.

---

### Task 1: Estados y fusión

- [x] Pruebas de color, «Ayuda», fusión y el servicio en memoria.
- [x] Implementar `dashboard.ts`, `sync/marks.ts` y el texto «Limpia».

### Task 2: Pantalla y datos locales

- [x] Versión 2, `cleanUpdatedAt`, `deviceId`.
- [x] Pestaña Dashboard, detalle de solo lectura y cuatro botones.

### Task 3: Sincronización

- [x] Cliente que baja y sube con la app abierta.
- [x] Servicio HTTP y trabajo diferido de Android sin alarma.
