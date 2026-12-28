export const PATCH = async ({ request }: { request: Request }) => Response.json(await request.json());
