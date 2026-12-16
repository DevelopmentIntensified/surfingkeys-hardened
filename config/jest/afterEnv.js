const { TextEncoder, TextDecoder } = require('util');

// jsdom does not provide TextEncoder/TextDecoder, which some code under test uses.
if (typeof global.TextEncoder === 'undefined') {
    global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === 'undefined') {
    global.TextDecoder = TextDecoder;
}
