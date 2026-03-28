const unwrapApiData = (input) => {
  if (input && typeof input === 'object' && 'data' in input) {
    if (input.data && typeof input.data === 'object' && 'data' in input.data) {
      return input.data.data;
    }
    return input.data;
  }
  return input;
};

console.log(unwrapApiData({ data: { message: "ok", data: null } })); // expect null
console.log(unwrapApiData({ data: { message: "ok", data: [1,2] } })); // expect [1,2]
console.log(unwrapApiData({ data: null })); // expect null
console.log(unwrapApiData({ data: [1,2] })); // expect [1,2]
console.log(unwrapApiData({ message: "ok", data: [1,2] })); // expect [1,2]
