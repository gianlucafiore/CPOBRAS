# CPOBRAS Desktop (Tauri 2)

Consultá los [comandos de instalación, compilación, arranque y pruebas](../../docs/DESARROLLO.md)
y la [guía de primeros pasos](../../README.md).

Desde este directorio:

```bash
npm ci
npm run tauri dev
```

Para compilar el frontend y el escritorio:

```bash
npm run build
npm run tauri build -- --no-bundle
```

La interfaz permite gestionar presupuestos, metrados, ACU, directorios de
organización, listas de precios, conversiones explícitas y planificación con Gantt.
La persistencia es SQLite local, dentro del directorio de datos de la aplicación.
La base nunca se comparte por una carpeta de red.

`workspace.js` solo arranca la aplicación; `app.js` coordina sus servicios,
componentes, acciones y estado. Los comandos nativos están agrupados en
`src-tauri/src/commands/`. `src-tauri/permissions/workspace.toml` declara las
operaciones que puede invocar exclusivamente la ventana principal local.

Los roles cargados en Organización definen responsabilidades de trabajo. Esta
versión local no implementa inicio de sesión ni aislamiento entre usuarios del
mismo equipo; la [vinculación P2P](../../docs/P2P.md) autentica el equipo invitado y controla sus permisos por obra y apartado.
