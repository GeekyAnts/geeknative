# Managed by geeknative: replaced on upgrade. Add your own targets to the root Makefile.

GEEKNATIVE ?= ./node_modules/.bin/geeknative
# `make check ENV=staging` builds the staging environment from contracts/config.json.
ENV_PREFIX = $(if $(ENV),GEEKNATIVE_ENV=$(ENV) )

.PHONY: help doctor gen import-api native-module packages add-package gen-ios gen-android gen-web font pin upgrade migrate build build-ios build-android build-web check check-contracts check-ios check-android check-web lint lint-ios lint-android lint-web parity run-ios run-android run-web run-all hot

# `make run-android HOT=1` or `make run-android hot`. Make itself rejects `--hot`.
HOT_FLAG = $(if $(or $(HOT),$(filter hot,$(MAKECMDGOALS))),--hot)

help: ## List the commands
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  make %-16s %s\n", $$1, $$2}'

doctor: ## Check toolchains (FIX=1 installs what it can)
	@$(GEEKNATIVE) doctor $(if $(FIX),--fix)

gen: ## Regenerate app code from contracts/, assets/, and the shared Rust crate
	@$(GEEKNATIVE) gen

import-api: ## Write core/crates/app/src/api Rust from an OpenAPI file: make import-api SPEC=openapi.json
	@$(GEEKNATIVE) import-api "$(SPEC)"

native-module: ## Scaffold a native function across all platforms and core/crates/app/src/native.rs: make native-module NAME=vibrate
	@$(GEEKNATIVE) native-module "$(NAME)"

packages: ## List capability packages in this checkout. Use one before writing device code.
	@$(GEEKNATIVE) packages

add-package: ## Install a capability package and regenerate: make add-package CRATE=geeknative-location
	@$(GEEKNATIVE) add-package "$(CRATE)"

gen-ios: ## gen, and compile the iOS Rust static libraries
	@$(GEEKNATIVE) gen ios

gen-android: ## gen, and compile the Android Rust libraries
	@$(GEEKNATIVE) gen android

gen-web: ## gen, and compile the Rust crate to WebAssembly
	@$(GEEKNATIVE) gen web

font: ## Switch the shared typeface (FAMILY="Open Sans" from Google Fonts, or FAMILY=system)
	@$(GEEKNATIVE) font $(FAMILY)

pin: ## Pin the project to a fresh snapshot of the geeknative checkout it came from
	@$(GEEKNATIVE) pin

upgrade: ## Replace framework files from the installed geeknative (DRY_RUN=1, FORCE=1)
	@$(GEEKNATIVE) upgrade $(if $(DRY_RUN),--dry-run) $(if $(FORCE),--force)

migrate: ## Apply pending project-owned migrations (DRY_RUN=1)
	@$(GEEKNATIVE) migrate $(if $(DRY_RUN),--dry-run)

build: ## Compile every app without tests
	@$(ENV_PREFIX)$(GEEKNATIVE) build all

build-ios: ## Compile the iOS app for the simulator, without tests
	@$(ENV_PREFIX)$(GEEKNATIVE) build ios

build-android: ## Assemble the Android debug app, without unit tests
	@$(ENV_PREFIX)$(GEEKNATIVE) build android

build-web: ## Type-check the web app, without Vitest or a production build
	@$(ENV_PREFIX)$(GEEKNATIVE) build web

check: ## Validate contracts, then build and test every app in this project
	@$(ENV_PREFIX)$(GEEKNATIVE) check all

check-contracts: ## Validate contracts and check generated code is current
	@$(GEEKNATIVE) check contracts

check-ios: ## Build and test the iOS app
	@$(ENV_PREFIX)$(GEEKNATIVE) check ios

check-android: ## Build and test the Android app
	@$(ENV_PREFIX)$(GEEKNATIVE) check android

check-web: ## Type-check, test and build the web app
	@$(ENV_PREFIX)$(GEEKNATIVE) check web

parity: ## Update spec/parity.md from feature specs and tests
	@$(GEEKNATIVE) parity

lint: ## Find hardcoded text, unknown test IDs, centered titles and stale specs (make check runs it too)
	@$(GEEKNATIVE) lint

lint-ios: ## Lint the iOS app's code only (make check-ios runs it too)
	@$(GEEKNATIVE) lint ios

lint-android: ## Lint the Android app's code only (make check-android runs it too)
	@$(GEEKNATIVE) lint android

lint-web: ## Lint the web app's code only (make check-web runs it too)
	@$(GEEKNATIVE) lint web

run-ios: ## Build and launch the iOS app in a simulator (live UI hot reload: HOT=1, or add the hot goal; Make rejects --hot)
	@$(ENV_PREFIX)$(GEEKNATIVE) run ios $(HOT_FLAG)

run-android: ## Build and launch the Android app on an emulator or device (live UI hot reload: HOT=1, or add the hot goal; Make rejects --hot)
	@$(ENV_PREFIX)$(GEEKNATIVE) run android $(HOT_FLAG)

run-web: ## Start the web dev server
	@$(ENV_PREFIX)$(GEEKNATIVE) run web

run-all: ## Start web and drive iOS/Android from one terminal (native hot reload: HOT=1, or add the hot goal; Make rejects --hot)
	@$(ENV_PREFIX)$(GEEKNATIVE) run all $(HOT_FLAG)

hot: ## Add to run-ios, run-android, or run-all for live UI hot reload (Make rejects --hot)
	@:
