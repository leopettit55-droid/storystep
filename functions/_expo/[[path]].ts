import { serveCodeFile } from "../../server/codeFiles";

export const onRequest: PagesFunction = ({ next }) => serveCodeFile(() => next());
