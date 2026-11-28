# arquitectura-propuesta — qwen3coder (code)
modelo: unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K
tok/s: 73  wall: 5.7s  prompt_tok: 207  compl_tok: 404  finish: stop

## respuesta

1. **Persistencia**: Se utiliza Spring Data JPA con Hibernate como implementación por defecto, manteniendo las entidades JPA existentes pero adaptadas al nuevo contexto. Se aplica el patrón **Repository** para encapsular el acceso a datos, y se usa una capa de **Service** para manejar las operaciones transaccionales.

2. **Capas**: La lógica de negocio reside en **servicios** (Spring Services) que son inyectados en los controladores REST. Se separa claramente la capa de presentación (React) de la lógica de negocio, que se encuentra en el backend (Spring Boot). Se evita la lógica de negocio en los controladores o repositorios.

3. **Manejo de errores**: Se implementa un **Global Exception Handler** con `@ControllerAdvice` para capturar excepciones y devolver respuestas estructuradas en formato JSON. Se usan códigos HTTP semánticos y mensajes de error claros, con un mecanismo de logging centralizado.

4. **Borde con el frontend**: Se expone una API RESTful con endpoints bien definidos, siguiendo buenas prácticas como URIs REST, uso de verbos HTTP correctos, y respuestas consistentes. Se aplica el patrón **DTO (Data Transfer Object)** para encapsular los datos que se envían al frontend, evitando exponer directamente las entidades.

5. **Integración de emails**: Se implementa un **servicio de notificaciones** (por ejemplo, `EmailService`) que encapsula la lógica de envío de emails, usando `JavaMailSender` de Spring. Este servicio se inyecta en los servicios de negocio donde se requiere enviar correos, manteniendo el acoplamiento bajo y facilitando pruebas y futuras modificaciones.
