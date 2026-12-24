export class NodeWorkerPool {
  constructor() {
    throw new Error(
      'File import needs a thread of its own, which a Worker does not have. Run the import on the machine version.'
    );
  }
}
