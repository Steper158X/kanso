import { mount, signal, Text, View } from "nsh";
import { Button } from "./button";
import { ReorderList } from "./reorder-list";

/** A list that changes by itself a second after "change" is pressed, for the test of a drag it happens in. */
function App() {
  const items = signal(Array.from({ length: 40 }, (_, i) => ({ id: `i${i}` })));
  const start = (count: number) => setTimeout(() => items.set([...items().slice(count), { id: "added" }]), 1000);
  return (
    <View class="flex-1">
      <Button testID="append" onPress={() => start(0)}><Text>append</Text></Button>
      <Button testID="trim" onPress={() => start(3)}><Text>trim</Text></Button>
      <Button testID="trim-dragged" onPress={() => start(8)}><Text>trim more</Text></Button>
      <Text testID="order">{items().map((item) => item.id).join(" ")}</Text>
      <ReorderList
        testID="list"
        rowID="row"
        items={items()}
        keyOf={(item) => item.id}
        onPress={() => {}}
        onMove={(from, to) => {
          const next = items().slice();
          next.splice(to, 0, ...next.splice(from, 1));
          items.set(next);
        }}
      >
        {(item: { id: string }) => <Text>{item.id}</Text>}
      </ReorderList>
    </View>
  );
}

mount(() => <App />);
