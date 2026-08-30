# ADR 0006 — Access control via on-site agent

## Status

Accepted

## Context

Hikvision ISAPI credentials must not live in the browser or in Vercel if we can keep them on the property LAN.

## Decision

An on-site agent (Electron app) polls `/api/access/agent/*` with a device token. The cloud stores jobs and encrypted device secrets for service-role use only. The browser never talks ISAPI.

## Consequences

Door provision/revoke is asynchronous (job queue). Payment-gated unlock is out of scope until a later spec. Device passwords stay on-site per `.env.example`.
