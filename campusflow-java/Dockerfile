FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml ./
COPY src ./src
RUN mvn -B clean package -DskipTests

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=build /build/target/campusflow-java-1.0-SNAPSHOT.jar app.jar

# The app opens a SQLite file at data/campusflow.db relative to the working directory.
# Build trigger: overview endpoint added
RUN mkdir -p /app/data

ENV SERVER_PORT=4318
EXPOSE 4318

ENTRYPOINT ["sh", "-c", "java -Dserver.port=${PORT:-4318} -jar app.jar"]
