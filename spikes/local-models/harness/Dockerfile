# Runtime del harness del shootout: node 22 (para el harness) + JDK (para el
# check de compilación de los destinos Java) + jakarta.persistence-api (para
# compilar entidades Spring/JPA). Se corre con --network host para alcanzar los
# endpoints de la Station AI. Independiente del producto.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends default-jdk-headless curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# jakarta.persistence-api en el classpath para compilar las entidades destino.
RUN mkdir -p /opt/jars \
 && curl -fsSL -o /opt/jars/jakarta.persistence-api.jar \
    https://repo1.maven.org/maven2/jakarta/persistence/jakarta.persistence-api/3.1.0/jakarta.persistence-api-3.1.0.jar

ENV CAK_JAKARTA_JAR=/opt/jars/jakarta.persistence-api.jar
WORKDIR /app
