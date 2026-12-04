.PHONY: generate backend-run backend-test backend-build

SQLC ?= $(shell which sqlc 2>/dev/null || echo $(HOME)/go/bin/sqlc)

generate:
	cd backend && $(SQLC) generate
	cd backend && go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@latest --config=internal/httpapi/oapi-codegen.yaml ../api/openapi.yaml

backend-run:
	cd backend && go run ./cmd/server

backend-test:
	cd backend && go test -v ./...

backend-build:
	cd backend && go build -o bin/git-kingdoms ./cmd/server
