# Pasos para arrancar con Claude Code

## 1. Preparar el repo en tu compu

```bash
# Descomprime el v1 zip que ya tienes
unzip plg-dashboard.zip
cd plg-dashboard

# Copia los dos archivos de handoff a la raíz del repo
cp /ruta/donde/los/guardaste/CLAUDE.md ./
cp /ruta/donde/los/guardaste/v2_BUILD_BRIEF.md ./

# Inicializa git (si no lo has hecho)
git init
git add .
git commit -m "v1 baseline"

# Instala dependencias
npm install
```

## 2. Arrancar Claude Code

```bash
claude
```

(Si no lo tienes instalado: `npm install -g @anthropic-ai/claude-code` primero.)

## 3. Mensaje inicial

Copia y pega esto exactamente:

---

Hola. Antes de hacer cualquier cosa, lee estos dos archivos en orden:

1. `CLAUDE.md` — contexto persistente del proyecto, convenciones, arquitectura, stack
2. `v2_BUILD_BRIEF.md` — el work item activo, el plan paso a paso de v2

Después de leerlos:

1. Confirma en 3-4 líneas qué entendiste del proyecto y de v2 (no me repitas todo, solo verifica que lo cazaste)
2. Pregúntame cualquier cosa que no esté clara antes de tirar código
3. Si todo está claro, procede con el Step 1 del brief (schema SQL v2). Después cada Step en orden.
4. Al terminar cada Step, hazme un resumen breve de qué hiciste y pasa al siguiente.
5. Antes de declarar "done", corre `npx tsc --noEmit` y `npx next build` con env vars placeholder según el brief.

Modo de trabajo:
- Edita archivos directamente, no me pegues bloques de código en chat a menos que te pida revisarlos
- Si vas a hacer un cambio destructivo (borrar archivo, reemplazar schema), avísame antes
- Comunícate en mezcla español/inglés casual
- Si te trabas, propón una alternativa concreta, no me preguntes "¿qué quieres?"

Empieza.

---

## 4. Tips mientras trabaja

- **Para parar y revisar**: presiona `Esc` durante una respuesta para interrumpir
- **Para que retome contexto** si se pierde: dile "re-lee CLAUDE.md y v2_BUILD_BRIEF.md y dime en qué Step vas"
- **Para que use tu Supabase real**: cuando termine el build, ejecuta el SQL nuevo en tu proyecto Supabase. Después configura `.env.local` con las keys reales y corre `npm run dev` para probar localmente.
- **Si algo se ve raro**: pídele "muéstrame el diff de lo que cambiaste en este archivo" — él guarda los cambios y te los puede enseñar.

## 5. Después de v2

Cuando termine, te conviene:

1. Revisar manualmente los archivos clave (`lib/scaling.ts`, las páginas `/creatives*`)
2. Hacer un test rápido: instalar Supabase localmente (o usar el de Vercel), correr el SQL, probar `npm run dev`
3. Si todo bien, push a GitHub y deploy en Vercel
4. Configurar las env vars en Vercel
5. Empezar a refrescar el dashboard normalmente — las primeras 24-48h se llena el histórico
6. Después de 2-3 días con datos reales, vuelves con Claude Code para ajustar thresholds, agregar features, etc.

## Si quieres invocar a Claude con un comando rápido

Crea un alias para arrancar siempre en este proyecto:

```bash
# En tu ~/.zshrc o ~/.bashrc:
alias plg='cd ~/code/plg-dashboard && claude'
```

Después solo escribes `plg` y arranca con el contexto del proyecto.
