/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent_instagram_harness from "../agent_instagram_harness.js";
import type * as agent_instagram_harness_messages from "../agent_instagram_harness_messages.js";
import type * as agent_instagram_package from "../agent_instagram_package.js";
import type * as agent_internal_api from "../agent_internal_api.js";
import type * as agent_node_helpers from "../agent_node_helpers.js";
import type * as agent_run_data from "../agent_run_data.js";
import type * as agent_run_preparation from "../agent_run_preparation.js";
import type * as agent_schemas from "../agent_schemas.js";
import type * as agents from "../agents.js";
import type * as ai from "../ai.js";
import type * as ai_errors from "../ai_errors.js";
import type * as ai_image_pipeline from "../ai_image_pipeline.js";
import type * as ai_node_data from "../ai_node_data.js";
import type * as ai_retry from "../ai_retry.js";
import type * as ai_text_pipeline from "../ai_text_pipeline.js";
import type * as ai_utils from "../ai_utils.js";
import type * as ai_video_pipeline from "../ai_video_pipeline.js";
import type * as auth from "../auth.js";
import type * as authz_helpers from "../authz_helpers.js";
import type * as batch_validation_utils from "../batch_validation_utils.js";
import type * as billing from "../billing.js";
import type * as billing_utils from "../billing_utils.js";
import type * as canvasGraph from "../canvasGraph.js";
import type * as canvases from "../canvases.js";
import type * as credits from "../credits.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as edges from "../edges.js";
import type * as freepik from "../freepik.js";
import type * as freepik_client from "../freepik_client.js";
import type * as freepik_search from "../freepik_search.js";
import type * as freepik_tasks from "../freepik_tasks.js";
import type * as freepik_transforms from "../freepik_transforms.js";
import type * as helpers from "../helpers.js";
import type * as http from "../http.js";
import type * as image_transform_mutations from "../image_transform_mutations.js";
import type * as image_transforms from "../image_transforms.js";
import type * as job_credit_flow from "../job_credit_flow.js";
import type * as media from "../media.js";
import type * as migrations from "../migrations.js";
import type * as node_status_helpers from "../node_status_helpers.js";
import type * as node_type_validator from "../node_type_validator.js";
import type * as nodes from "../nodes.js";
import type * as nodes_delete_cleanup from "../nodes/delete_cleanup.js";
import type * as nodes_grouping from "../nodes/grouping.js";
import type * as nodes_idempotency from "../nodes/idempotency.js";
import type * as nodes_validation from "../nodes/validation.js";
import type * as nodes_write_helpers from "../nodes/write_helpers.js";
import type * as onboarding from "../onboarding.js";
import type * as openrouter from "../openrouter.js";
import type * as pexels from "../pexels.js";
import type * as presets from "../presets.js";
import type * as provider_polling from "../provider_polling.js";
import type * as storage from "../storage.js";
import type * as stripe_client from "../stripe_client.js";
import type * as stripe_setup from "../stripe_setup.js";
import type * as stripe_webhooks from "../stripe_webhooks.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent_instagram_harness: typeof agent_instagram_harness;
  agent_instagram_harness_messages: typeof agent_instagram_harness_messages;
  agent_instagram_package: typeof agent_instagram_package;
  agent_internal_api: typeof agent_internal_api;
  agent_node_helpers: typeof agent_node_helpers;
  agent_run_data: typeof agent_run_data;
  agent_run_preparation: typeof agent_run_preparation;
  agent_schemas: typeof agent_schemas;
  agents: typeof agents;
  ai: typeof ai;
  ai_errors: typeof ai_errors;
  ai_image_pipeline: typeof ai_image_pipeline;
  ai_node_data: typeof ai_node_data;
  ai_retry: typeof ai_retry;
  ai_text_pipeline: typeof ai_text_pipeline;
  ai_utils: typeof ai_utils;
  ai_video_pipeline: typeof ai_video_pipeline;
  auth: typeof auth;
  authz_helpers: typeof authz_helpers;
  batch_validation_utils: typeof batch_validation_utils;
  billing: typeof billing;
  billing_utils: typeof billing_utils;
  canvasGraph: typeof canvasGraph;
  canvases: typeof canvases;
  credits: typeof credits;
  crons: typeof crons;
  dashboard: typeof dashboard;
  edges: typeof edges;
  freepik: typeof freepik;
  freepik_client: typeof freepik_client;
  freepik_search: typeof freepik_search;
  freepik_tasks: typeof freepik_tasks;
  freepik_transforms: typeof freepik_transforms;
  helpers: typeof helpers;
  http: typeof http;
  image_transform_mutations: typeof image_transform_mutations;
  image_transforms: typeof image_transforms;
  job_credit_flow: typeof job_credit_flow;
  media: typeof media;
  migrations: typeof migrations;
  node_status_helpers: typeof node_status_helpers;
  node_type_validator: typeof node_type_validator;
  nodes: typeof nodes;
  "nodes/delete_cleanup": typeof nodes_delete_cleanup;
  "nodes/grouping": typeof nodes_grouping;
  "nodes/idempotency": typeof nodes_idempotency;
  "nodes/validation": typeof nodes_validation;
  "nodes/write_helpers": typeof nodes_write_helpers;
  onboarding: typeof onboarding;
  openrouter: typeof openrouter;
  pexels: typeof pexels;
  presets: typeof presets;
  provider_polling: typeof provider_polling;
  storage: typeof storage;
  stripe_client: typeof stripe_client;
  stripe_setup: typeof stripe_setup;
  stripe_webhooks: typeof stripe_webhooks;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
  stripe: import("@convex-dev/stripe/_generated/component.js").ComponentApi<"stripe">;
};
