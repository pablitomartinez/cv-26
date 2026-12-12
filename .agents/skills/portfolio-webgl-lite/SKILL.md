---
name: portfolio-webgl-lite
description: Implementa acentos WebGL/3D ligeros con ogl en el portfolio, con carga diferida por viewport, pausa automática, límites de DPR, respeto a movimiento reducido y fallback CSS, preservando los tokens del tema, la legibilidad y la accesibilidad.
---

# Portfolio WebGL Lite

## Alcance

Añadir o modificar acentos WebGL/3D de bajo coste visual en secciones existentes del portfolio. Seguir las reglas generales de `AGENTS.md` y la skill `portfolio-frontend`; esta skill define únicamente las restricciones técnicas, de rendimiento y de integración visual para gráficos.

## Dependencias

1. Usar `ogl`, ya instalado en el proyecto, como primera y predeterminada opción para cualquier canvas WebGL. Mantener en `0 KB` el peso de nuevas dependencias.
2. No agregar Three.js, `@react-three/fiber`, `@react-three/drei`, cargadores de modelos ni librerías de shaders. Solo evaluar una alternativa 3D si `ogl` no cubre el caso y el usuario lo autoriza de forma explícita.
3. Reutilizar los patrones de inicialización de `ogl` ya presentes en el repositorio antes de introducir abstracciones nuevas.
4. Usar un único contexto WebGL por acento visual; no crear contextos adicionales en paralelo ni duplicar canvas por breakpoint.

## Carga y ciclo de vida

1. No inicializar el contexto WebGL durante el render de React. Montar canvas y renderer solo cuando la sección entre en pantalla usando `IntersectionObserver`.
2. Mantener el canvas desmontado hasta la primera intersección con el viewport; una vez creado, conservarlo y controlar su ejecución sin recrear el contexto en cada scroll.
3. Pausar `requestAnimationFrame` cuando la sección salga del viewport o cuando `document.visibilityState` pase a `hidden` mediante `visibilitychange`. Reanudar solo al volver a ser visible y con la pestaña activa.
4. Acumular tiempo con delta limitado (por ejemplo `min(dt, 1 / 30)`) para evitar saltos visuales tras una pausa; no derivar la animación directamente del timestamp absoluto.
5. En el cleanup de `useEffect`: cancelar el frame pendiente, desconectar `IntersectionObserver`, `ResizeObserver` y `MutationObserver`, quitar todos los listeners (`visibilitychange`, `pointermove`, cambios de `prefers-reduced-motion`), retirar el canvas del DOM y liberar el contexto con `WEBGL_lose_context?.loseContext()`.
6. Soportar re-montajes y entornos de desarrollo con doble ejecución de efectos: cada inicialización debe poder limpiarse por completo sin dejar listeners ni contextos huérfanos.

## Rendimiento móvil y accesibilidad

1. Limitar el `dpr` del renderer a un máximo de `1.25` en escritorio y `1` en mobile o punteros gruesos (`pointer: coarse` / ancho compacto). Recalcular el límite al redimensionar si cambia el modo de dispositivo.
2. Respetar `prefers-reduced-motion`: con la preferencia activa, renderizar un único frame estático (o mostrar directamente el fallback CSS) y no iniciar el bucle de animación. Escuchar cambios de la media query para activar o desactivar la animación.
3. El canvas y su contenedor deben usar `pointer-events: none`, `aria-hidden="true"` y no contener elementos enfocables, para no bloquear scroll, selección, clics ni navegación por teclado.
4. Proveer siempre un fallback CSS limpio (gradiente suave con tokens del tema) que se muestre si WebGL no está disponible, falla la creación del contexto o falla la compilación de shaders. Nunca dejar la sección vacía ni un canvas negro.
5. Usar `ResizeObserver` sobre el contenedor para ajustar tamaño y aspecto; no escuchar `resize` de ventana para cada frame.
6. Mantener shaders de baja frecuencia y pocos uniforms. Evitar asignaciones, creación de objetos o lectura de estilos dentro del bucle de render; actualizar colores solo al inicializar o al cambiar el tema.

## Coherencia visual

1. Tomar los colores de los tokens CSS del tema activo, principalmente `--primary` y las superficies (`--background`, `--surface`). No codificar colores de marca ni duplicar paletas.
2. Aplicar opacidades bajas y bordes suavizados con máscara degradada (CSS y/o shader) para integrar el efecto con el fondo de la sección. El acento no debe competir con la legibilidad del contenido ni reducir el contraste del texto.
3. Sincronizar el color del shader cuando cambie el tema (por ejemplo observando la clase `dark` en `document.documentElement`) sin recrear el contexto WebGL.
4. Limitar la reacción al cursor a escritorio con puntero fino y a una intensidad muy leve; en mobile o con movimiento reducido no debe existir interacción con el puntero.
5. No alterar textos, traducciones i18n, estructura de tarjetas, navegación ni el Hero al integrar un acento WebGL. El efecto debe poder retirarse sin cambios de contenido.

## Revisión

- Ejecutar `npm run build` y `npm run lint` cuando estén disponibles; no agregar scripts ni dependencias para validar.
- Verificar visualmente móvil y escritorio, tema claro y oscuro, sección fuera y dentro del viewport, pestaña oculta, `prefers-reduced-motion` activo y WebGL deshabilitado.
- Confirmar en el diff que solo cambiaron el componente aislado, la integración mínima y los archivos autorizados.
- Informar por separado los controles ejecutados, los resultados obtenidos y cualquier prueba visual o de dispositivo que quede pendiente.
