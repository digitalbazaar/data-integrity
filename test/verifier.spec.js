import {DataIntegrityProof} from '../lib/index.js';
import {expect} from 'chai';

describe('per-proof verifier', () => {
  function setup({algorithm = 'test', createVerifyData} = {}) {
    const imports = [];
    const checks = [];
    const suite = new DataIntegrityProof({cryptosuite: {
      name: 'test', requiredAlgorithm: 'test',
      async createVerifier({verificationMethod}) {
        const {id} = verificationMethod;
        imports.push(id);
        return {
          algorithm,
          async verify({data}) {
            checks.push(id);
            return data === id;
          }
        };
      },
      createVerifyData: createVerifyData || (async ({getVerifier,
        verificationMethod}) => {
        const [a, b] = await Promise.all([getVerifier(), getVerifier()]);
        expect(a).to.equal(b);
        return verificationMethod.id;
      })
    }});
    const run = id => suite.verifyProof({
      proof: {verificationMethod: id, proofValue: 'z2'},
      documentLoader: async url => ({document: {id: url}})
    });
    return {run, imports, checks, suite};
  }

  it('shares one import within a proof and isolates concurrent calls',
    async () => {
      const {run, imports, checks} = setup();
      const results = await Promise.all(['a', 'b', 'a'].map(run));
      expect(results.every(r => r.verified)).to.equal(true);
      expect(imports.sort()).to.deep.equal(['a', 'a', 'b']);
      expect(checks.sort()).to.deep.equal(['a', 'a', 'b']);
    });

  it('retains lazy creation for suites ignoring getVerifier', async () => {
    const {run, imports} = setup({
      async createVerifyData({verificationMethod}) {
        expect(imports).to.have.length(0);
        return verificationMethod.id;
      }
    });
    expect((await run('a')).verified).to.equal(true);
    expect(imports).to.deep.equal(['a']);
  });

  it('checks the algorithm before using a shared verifier', async () => {
    const {run, checks} = setup({algorithm: 'other'});
    const result = await run('a');
    expect(result.verified).to.equal(false);
    expect(result.error.message).to.include('required algorithm');
    expect(checks).to.have.length(0);
  });

  it('ignores a verifier supplied by a direct caller', async () => {
    const {suite, imports} = setup();
    const result = await suite.verifySignature({
      verificationMethod: {id: 'a'}, proof: {proofValue: 'z2'},
      verifyData: 'b', verifier: {algorithm: 'test', verify: async () => true}
    });
    expect(result).to.equal(false);
    expect(imports).to.deep.equal(['a']);
  });

  it('does not retain a failed import across verifications', async () => {
    const {run, suite} = setup();
    const original = suite.createVerifier;
    const error = new Error('import failed');
    suite.createVerifier = async () => {
      throw error;
    };
    expect((await run('a')).error).to.equal(error);
    suite.createVerifier = original;
    expect((await run('a')).verified).to.equal(true);
  });
});
