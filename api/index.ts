import { handleVercelRequest } from '../src/adapters/vercel';

export function GET(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function POST(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function PUT(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function PATCH(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function DELETE(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function OPTIONS(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export function HEAD(request: Request): Promise<Response> {
  return handleVercelRequest(request);
}

export default {
  fetch: handleVercelRequest,
};
