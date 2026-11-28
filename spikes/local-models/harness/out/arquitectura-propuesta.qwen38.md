# arquitectura-propuesta — qwen38 (general)
modelo: unsloth/Qwen3.8-27B-GGUF:Q6_K
tok/s: 17  wall: 110.6s  prompt_tok: 223  compl_tok: 1887  finish: stop

## razonamiento (thinking)

We need answer in Spanish. User asks: "Sos un arquitecto de software. Proponés la arquitectura del sistema destino (patrones y reglas), en prosa concisa, no código. Un sistema legacy (Seam 2 + JSF) tiene: pantallas JSF, componentes Seam con la lógica de negocio, entidades JPA sobre MySQL, y un punto de integración que envía emails de confirmación a un SMTP externo. Se migra a React + Spring Boot. Proponé la arquitectura del destino (patrones y reglas para que todo salga uniforme). Cubrí al menos: (1) persistencia, (2) capas (dónde va la lógica de negocio), (3) manejo de errores, (4) el borde con el frontend, (5) cómo tratar el punto de integration (el email). Conciso."

Need produce concise prose, no code. Need cover architecture destination patterns and rules. Need likely mention modular monolith, hexagonal/clean? React SPA + Spring Boot REST/JSON. Persistence: Spring Data JPA, repositories, entities, migrations Flyway/Liquibase, no business logic in entities? Maybe domain services. Layers: presentation (REST controllers), application services (use cases/orchestration), domain (business rules), infrastructure (JPA, email). Business logic in domain/application, not controllers. Errors: global exception handler, problem details RFC 7807, domain exceptions mapped to HTTP, validation errors, no stack traces. Border: REST/JSON API, OpenAPI, DTOs, stateless, auth maybe JWT/OAuth, idempotency? React consumes API, no server-side JSF. Email: treat as external port/adapter, async via outbox/event, transactional outbox to ensure consistency, retry, idempotency, dead-letter, observability. Maybe if confirmation email tied to transaction, use transactional outbox or Spring events + async. Need concise. Could structure numbered. Ensure no code. Maybe mention rules: one module per bounded context? Uniform naming? Let's craft in Spanish, concise but thorough.

Need final only. Ensure no code. Could include "Arquitectura destino: monolito modular Spring Boot + SPA React".

Let's draft:

- Overall: modular monolith, hexagonal: domain core, application services, adapters (REST, JPA, email). React only UI.
1 Persistence: Spring Data JPA + MySQL; entities as persistence models or domain? Rule: repositories in infrastructure, domain services use repository interfaces; migrations versioned; no direct SQL in services; transactions at application service level; avoid N+1; use DTOs at API.
2 Layers: Controllers thin: validate input, map to command, call application service. Application service orchestrates use case, transaction, calls domain and infra. Domain contains business rules, entities/value objects, domain events. Infrastructure implements ports: JPA repositories, email client. Business logic never in controllers or React.
3 Errors: exceptions domain/application; global @ControllerAdvice maps to ProblemDetail; validation errors 400; not found 404; conflict 409; external email failure not fail user if outbox? Need consistent error codes. Log with correlation id. No raw stack.
4 Frontend border: REST/JSON API, versioned /api/v1, OpenAPI, DTOs, stateless, auth via token, CORS, idempotency keys for mutations, pagination/filtering. React calls API, no direct DB.
5 Email: port EmailSender; adapter SMTP. Do not send synchronously in request if possible. Use transactional outbox: write email event in same DB transaction as business change; relay publishes to SMTP with retry, idempotency, dead-letter, metrics. If immediate required, async queue. Rule: email failure doesn't roll back business operation unless business requires; track status.

Need maybe mention Seam components become application/domain services. JSF pages become React routes. JPA entities remain but maybe separated.

Concise. Final in Spanish. Ensure no code. Could be bullet list. User asked "en prosa concisa, no código" but bullets okay? Prosa maybe paragraphs. We can use numbered sections. No code. Let's produce.

## respuesta

Arquitectura destino: **monolito modular Spring Boot** con núcleo orientado a dominio y **React como SPA** que consume una API REST/JSON. La idea es que el frontend sea solo presentación, la lógica de negocio viva en el backend, y las dependencias externas (MySQL, SMTP) queden aisladas en adaptadores.

1. **Persistencia**  
Usar **Spring Data JPA + MySQL** como mecanismo de persistencia, pero no mezclarlo con la lógica de negocio. Las entidades JPA deben ser modelos de persistencia o modelos de dominio simples, según el caso, y los repositorios deben vivir en la capa de infraestructura. Toda migración de esquema debe ser versionada con **Flyway o Liquibase**. Las transacciones se abren a nivel de servicio de aplicación, no en controladores ni en repositorios. Regla uniforme: ningún componente de UI ni controlador accede directamente a JPA; siempre pasa por un servicio.

2. **Capas y ubicación de la lógica de negocio**  
Dividir el backend en capas claras:

- **Controladores REST**: solo reciben peticiones, validan entrada básica, mapean DTOs y delegan a servicios de aplicación. No contienen reglas de negocio.
- **Servicios de aplicación**: orquestan casos de uso, abren transacciones, coordinan repositorios, eventos y adaptadores. Aquí va la lógica de flujo, no la regla de negocio pura.
- **Dominio**: contiene entidades, objetos de valor, reglas de negocio, invariantes y eventos de dominio. Es el corazón del sistema.
- **Infraestructura**: implementa detalles técnicos: JPA, SMTP, configuración, seguridad, mensajería, etc.

Los componentes Seam legacy deben migrar a servicios de aplicación o servicios de dominio, según su responsabilidad. Regla: si una regla cambia por negocio, debe estar en dominio; si cambia por tecnología, debe estar en infraestructura.

3. **Manejo de errores**  
Definir una estrategia uniforme de errores con excepciones de dominio y de aplicación, mapeadas a respuestas HTTP consistentes. Usar un **manejador global de excepciones** en Spring Boot para convertir errores en respuestas JSON estables, idealmente siguiendo **RFC 7807 Problem Details**. Reglas:

- Errores de validación: `400`.
- Recursos inexistentes: `404`.
- Conflictos de estado o duplicados: `409`.
- Errores de autorización: `401` o `403`.
- Errores internos: `500`, sin exponer stack traces.
- Errores de integración externa: no deben filtrar detalles internos; deben registrarse con contexto y, si corresponde, exponer un mensaje genérico.

Cada error debe tener código estable, mensaje legible y, si aplica, detalles de validación. El frontend debe poder tratar los errores de forma uniforme.

4. **Borde con el frontend**  
React no debe conocer JPA, Seam, MySQL ni SMTP. El borde debe ser una **API REST/JSON versionada**, por ejemplo `/api/v1/...`, documentada con **OpenAPI**. Los controladores exponen DTOs, no entidades JPA. La API debe ser stateless, con autenticación y autorización explícitas, CORS controlado, paginación en listados, filtros estables y operaciones mutables idempotentes cuando tenga sentido. Regla: React consume contratos, no implementaciones. Si una pantalla JSF tenía lógica de negocio, esa lógica debe moverse al backend; React solo muestra estado, captura input y llama a la API.

5. **Punto de integración: email de confirmación**  
Tratar el envío de email como un **adaptador externo**, no como parte del flujo síncrono principal. Definir un puerto o interfaz de dominio, por ejemplo “enviar confirmación”, y una implementación SMTP en infraestructura. La regla recomendada es usar **outbox transaccional**: cuando ocurre la operación de negocio, se persiste el evento o mensaje de email en la misma transacción que el cambio de datos. Un proceso separado o asincrónico lee ese outbox y envía el email al SMTP externo, con reintentos, idempotencia, métricas y cola de errores. Así, si el SMTP falla, la operación de negocio no se pierde ni se vuelve inconsistente. Si el negocio exige envío inmediato, puede usarse un envío asíncrono rápido, pero siempre con reintentos y trazabilidad. Regla: el email es un efecto secundario observable, no una regla de negocio acoplada al controlador.
