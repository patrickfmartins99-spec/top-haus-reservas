import { GOOGLE_REVIEW_DESTINATION } from '@/lib/domain/experience-message';

export function GET() {
  return Response.redirect(GOOGLE_REVIEW_DESTINATION, 302);
}
