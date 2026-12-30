import { handleFlowEndpoint } from '@/lib/whatsapp/flows/endpoint'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFlowEndpoint(request, (await params).id)
}
