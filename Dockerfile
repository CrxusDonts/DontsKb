FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --chown=10001:10001 backend-app/target/donts-backend.jar /app/server.jar
USER 10001:10001
ENV SERVER_ADDRESS=0.0.0.0
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/server.jar"]
