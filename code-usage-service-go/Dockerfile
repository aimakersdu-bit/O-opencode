FROM golang:1.21-alpine AS build

WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /out/code-usage-service-go ./cmd/server

FROM alpine:3.20

RUN addgroup -S app && adduser -S app -G app
COPY --from=build /out/code-usage-service-go /usr/local/bin/code-usage-service-go
USER app
EXPOSE 8091
ENTRYPOINT ["/usr/local/bin/code-usage-service-go"]
