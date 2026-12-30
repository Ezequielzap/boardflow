# BoardFlow — Pizarrón Online Colaborativo en Tiempo Real

Aplicación web Full-Stack de pizarrón virtual inspirada en la simplicidad de Paint, construida con **Angular 22 (Signals + Canvas 2D)** en el frontend y **NestJS + Socket.IO + MongoDB Atlas (Mongoose)** en el backend. Permite crear pizarras al instante sin registro obligatorio, dibujar solo de forma privada o invitar a otras personas con permisos configurables y colaboración en tiempo real.

<p>
  <img src="https://img.shields.io/badge/Angular-DD0031?style=for-the-badge&logo=angular&logoColor=white" alt="Angular" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/NestJS-E0234E?style=for-the-badge&logo=nestjs&logoColor=white" alt="NestJS" />
  <img src="https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white" alt="Socket.IO" />
  <img src="https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white" alt="MongoDB" />
</p>

---

## Despliegue en Producción

- **Aplicación Web (Vercel):** [https://boardflow-app.vercel.app/](https://boardflow-app.vercel.app/)
- **API REST y WebSockets (Render):** [https://boardflow-5f62.onrender.com/api/health](https://boardflow-5f62.onrender.com/api/health)

---

## Funcionalidades Principales

### 1. Motor de Dibujo Estilo Paint en Canvas 2D
- **Herramientas esenciales con atajos de teclado:** Seleccionar y mover (`V`), Mano/paneo (`H` o barra espaciadora), Lápiz suave con curvas cuadráticas (`P`), Goma real por composición `destination-out` sobre capa transparente (`E`), Balde de pintura para rellenar figuras o el fondo completo (`B`), Línea (`L`), Flecha (`A`), Rectángulo (`R`), Círculo/Elipse (`O`), Texto (`T`), Notas adhesivas / Post-its (`S`) y carga de **imágenes**.
- **Edición directa de objetos:** redimensionado libre desde **8 manejadores** (esquinas y bordes), selección múltiple con **`Ctrl + Clic`** o **cuadro de arrastre (marquee)**, **Copiar y Pegar (`Ctrl+C` / `Ctrl+V`)**, orden automático de capas al mover objetos, historial **`Ctrl+Z` / `Ctrl+Y`**, zoom libre y exportación a **PNG en alta definición**.
- **Barra contextual de Texto:** 10 tipografías populares, tamaño exacto (`8` a `150 px`), **Negrita**, **Cursiva**, **Subrayado** y fondo **Transparente / Opaco**.
- **Paleta y grosor integrados en el navbar:** paleta saturada en cuadrados con selector libre (`+`), grosor regulable hasta **`150 px`** y cambio instantáneo entre **Modo Oscuro y Modo Claro**.

### 2. Privacidad e Invitaciones sin Registro Obligatorio
- **Privada por defecto:** al crear una pizarra, el backend genera un `ownerToken` privado almacenado en el navegador del creador; si un tercero intenta acceder sin invitación habilitada, el servidor responde `403 Forbidden`.
- **Control en vivo desde el botón Invitar:** el creador habilita permisos mediante dos casilleros (**Ver** / **Dibujar**), copia el enlace de invitación o lo revoca en cualquier momento (expulsando automáticamente a los invitados conectados).

### 3. Colaboración en Tiempo Real con Socket.IO
- **Streaming en vivo (~30 FPS):** mientras un usuario dibuja o borra, los trazos y figuras se transmiten en tiempo real por memoria sin esperar a soltar el clic, y se persisten en MongoDB al finalizar el trazo.
- **Cursores y presencia:** cada invitado elige un apodo al ingresar y todos ven su cursor con nombre y color en vivo, junto con el contador de conectados (visible únicamente cuando hay más de una persona en la sala).

---

## Arquitectura del Proyecto

```text
boardflow/
├── backend/                          # API REST + WebSockets (NestJS + Socket.IO + Mongoose)
│   ├── src/
│   │   ├── main.ts                   # Bootstrap, CORS, ValidationPipe y límite de payload
│   │   ├── app.module.ts             # Conexión condicional a MongoDB Atlas o memoria local
│   │   └── boards/
│   │       ├── board.types.ts        # Tipos compartidos de pizarra y elementos
│   │       ├── schemas/board.schema.ts
│   │       ├── dto/board.dto.ts
│   │       ├── boards.service.ts     # Lógica de privacidad, tokens, permisos y persistencia
│   │       ├── boards.controller.ts  # Endpoints REST (/api/boards, /sharing, /elements)
│   │       └── boards.gateway.ts     # Salas Socket.IO, streaming en vivo, cursores y presencia
│   └── .env.example
└── frontend/                         # SPA en Angular 22 (Standalone + Signals + Canvas 2D)
    ├── public/favicon.svg
    ├── src/app/
    │   ├── models/board.model.ts
    │   ├── services/
    │   │   ├── board-api.service.ts
    │   │   ├── board-socket.service.ts
    │   │   └── canvas-renderer.ts
    │   └── pages/
    │       ├── home/                 # Inicio minimalista con bocetos de pizarrón y recientes
    │       └── board/                # Editor Canvas 2D, popovers Paint, texto y modal Invitar
    └── vercel.json
```

---

## API REST y Eventos WebSocket

### Endpoints REST
| Método | Ruta | Descripción |
| :---: | :--- | :--- |
| `GET` | `/api/health` | Estado del servicio y modo de persistencia (`mongodb` o `memory`) |
| `POST` | `/api/boards` | Crea una pizarra privada y devuelve `boardId`, `ownerToken` e `inviteCode` |
| `GET` | `/api/boards/:boardId` | Obtiene una pizarra validando `x-owner-token` o `?invite=...` |
| `PATCH` | `/api/boards/:boardId/sharing` | Actualiza título, permisos (`private`/`view`/`edit`) o revoca el enlace (solo creador) |
| `PUT` | `/api/boards/:boardId/elements` | Persiste el estado de los elementos y el fondo del lienzo |

### Eventos Socket.IO
- `board:join` — Validación de acceso, ingreso a sala `board:<id>` y actualización de `board:presence`.
- `board:cursor` / `board:cursor:leave` — Sincronización de cursores con apodo y color.
- `board:element:preview` / `board:element:preview-end` — Streaming efímero en vivo mientras se dibuja o borra.
- `board:element:upsert` / `board:element:delete` / `board:sync` / `board:bg` — Persistencia y sincronización de cambios.
- `board:role-changed` / `board:revoked` — Actualización instantánea de permisos o desconexión de invitados.

---

## Ejecución en Entorno Local

### 1. Backend (NestJS)
```bash
cd backend
npm install
# Opcional: copiá .env.example a .env y agregá tu MONGODB_URI (si queda vacío funciona en memoria)
npm run start:dev
```
Servidor disponible en `http://localhost:3000`.

### 2. Frontend (Angular 22)
```bash
cd frontend
npm install
npm start
```
Aplicación disponible en `http://localhost:4200`.

---

## Autor

**Ezequiel Hernán Zapata** — Técnico Universitario en Programación (UTN-FRA)  
Portfolio: [portfolio-ezequiel-zapata.vercel.app](https://portfolio-ezequiel-zapata.vercel.app/) · GitHub: [@Ezequielzap](https://github.com/Ezequielzap)
