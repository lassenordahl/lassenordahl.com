import { DurableObject } from "cloudflare:workers";

// The /draw page and its /pixels routes are gone. The drawings are still in this Durable Object's storage, and
// Cloudflare refuses a deploy that drops the class while it exists, so the empty class stays.
// To delete the drawings for good: remove this file, its export and its binding, and add a `deleted_classes` migration.
export class PixelCanvas extends DurableObject {}
