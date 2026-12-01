FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml ./
COPY src ./src
RUN mvn -B clean package -DskipTests

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=build /build/target/campusflow-java-1.0-SNAPSHOT.jar app.jar

ENV SERVER_PORT=4318
EXPOSE 4318

ENTRYPOINT ["sh", "-c", "java -Dserver.port=${PORT:-4318} -jar app.jar"]
